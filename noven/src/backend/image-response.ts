// A missing file, rejected access and a transient read failure need different recovery actions.
// Deliberately omit machine paths and the original exception from the browser response.
export function imageReadFailure(error:unknown):Response {
  const code=error && typeof error==='object' && 'code' in error ? error.code : undefined
  const status=code==='ENOENT'?404:
    code==='EACCES'||code==='EPERM'?403:
    code==='EINVAL'||code==='ELOOP'?422:503
  return new Response(null,{status,headers:{'cache-control':'no-store'}})
}
