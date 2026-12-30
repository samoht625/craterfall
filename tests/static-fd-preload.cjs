'use strict'

// Test-only preload. After the static handler has checked the file, fill the
// process file-descriptor table so the asynchronous open fails the way it does
// once aborted downloads have exhausted the limit. Descriptors are released
// shortly after so a server that handles the failure can keep serving.
const fs = require('fs')
const http = require('http')

const mark = process.env.FD_EXHAUST_MARK
const original = http.createServer

http.createServer = function createServerWithExhaustion(...args) {
  const server = original.apply(this, args)
  server.on('request', (req) => {
    let pathname = '/'
    try {
      pathname = new URL(req.url ?? '/', 'http://localhost').pathname
    } catch {
      return
    }
    if (!pathname.startsWith('/assets/')) return
    const fillers = []
    let code = ''
    try {
      for (;;) fillers.push(fs.openSync('/dev/null', 'r'))
    } catch (err) {
      code = err && err.code
    }
    if (code === 'EMFILE' && fillers.length > 0 && mark) {
      // Writing the marker needs a descriptor, so free one and take it back
      // before the static file's asynchronous open runs.
      const spare = fillers.pop()
      try {
        fs.closeSync(spare)
        fs.writeFileSync(mark, '1')
      } catch {
        // The parent treats a missing mark as a failed setup.
      }
      try {
        fillers.push(fs.openSync('/dev/null', 'r'))
      } catch {
        // The table is still full, so the static open fails.
      }
    }
    setTimeout(() => {
      for (const fd of fillers) {
        try {
          fs.closeSync(fd)
        } catch {
          // Already closed.
        }
      }
    }, 250).unref()
  })
  return server
}
