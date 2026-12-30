#!/usr/bin/env node
/** Expose only the project tools supported by this host and the current turn's grant. */
import { createInterface } from 'node:readline'
import {
  LIVE_RESOURCES,
  PROTOCOL_VERSION,
  readLiveResource,
} from './core.mjs'
import { callTool, listTools } from './tools.mjs'

const SERVER_INFO = {
  name: 'novex-card-mcp',
  version: PROTOCOL_VERSION,
}

function writeMessage(msg) {
  process.stdout.write(`${JSON.stringify(msg)}\n`)
}

function sendResult(id, result) {
  writeMessage({ jsonrpc: '2.0', id, result })
}

function sendError(id, code, message) {
  writeMessage({ jsonrpc: '2.0', id, error: { code, message } })
}

async function handleRequest(req) {
  const { id, method, params } = req
  if (method === 'notifications/initialized' || method === 'notifications/cancelled') {
    return
  }
  if (method === 'ping') {
    sendResult(id, {})
    return
  }
  if (method === 'initialize') {
    const clientVersion = typeof params?.protocolVersion === 'string' ? params.protocolVersion : '2024-11-05'
    sendResult(id, {
      protocolVersion: clientVersion,
      capabilities: {
        tools: { listChanged: false },
        resources: { subscribe: false, listChanged: false },
      },
      serverInfo: SERVER_INFO,
    })
    return
  }
  if (method === 'resources/list') {
    sendResult(id, {
      resources: LIVE_RESOURCES.map(({ uri, name, description, mimeType }) => ({
        uri,
        name,
        description,
        mimeType,
      })),
    })
    return
  }
  if (method === 'resources/read') {
    const uri = params?.uri
    if (typeof uri !== 'string' || !uri) {
      sendError(id, -32602, 'Missing required params.uri')
      return
    }
    try {
      const content = await readLiveResource(uri)
      sendResult(id, { contents: [content] })
    } catch (err) {
      sendError(id, -32602, err instanceof Error ? err.message : String(err))
    }
    return
  }
  if (method === 'tools/list') {
    try {
      sendResult(id, { tools: await listTools() })
    } catch {
      sendError(id, -32603, 'The desktop workspace grant has ended')
    }
    return
  }
  if (method === 'tools/call') {
    const name = params?.name
    const args = params?.arguments && typeof params.arguments === 'object' ? params.arguments : {}
    const result = await callTool(name, args)
    if (result) sendResult(id, result)
    else sendError(id, -32601, `Unknown tool: ${String(name)}`)
    return
  }

  if (id !== undefined) {
    sendError(id, -32601, `Method not found: ${String(method)}`)
  }
}

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity })
rl.on('line', (line) => {
  const trimmed = line.trim()
  if (!trimmed) return
  let parsed
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    return
  }
  void handleRequest(parsed)
})
