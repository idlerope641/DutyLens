#!/usr/bin/env node
// DutyLens program entry point, at the top of app/ where a launcher looks.
// Named main.js because that is a plain `*.js` source at the top of app/.
//
//   node main.js                          serve the build and keep running
//   node main.js --screenshot shot.png    serve, save a picture, exit
//
// The work lives in scripts/serve.mjs; this file takes the same arguments.
import './scripts/serve.mjs'
