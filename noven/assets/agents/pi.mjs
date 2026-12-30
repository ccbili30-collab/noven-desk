/** Register only this turn's Noven tools without writing to the author's Pi settings. */
import { callTool, listTools } from '../novex-card-mcp/src/tools.mjs'

export default async function noven(pi) {
  for (const { name, description, inputSchema } of await listTools()) {
    pi.registerTool({
      name, label: name, description, parameters: inputSchema,
      execute: (_id, args) => callTool(name, args),
    })
  }
}
