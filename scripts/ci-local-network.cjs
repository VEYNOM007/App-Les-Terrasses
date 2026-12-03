'use strict';

const { appendFileSync } = require('node:fs');
const { Socket } = require('node:net');

const report = process.env.CI_NETWORK_VIOLATIONS;
if (!report) throw new Error('CI_NETWORK_VIOLATIONS is required');

const loopback = new Set(['localhost', '127.0.0.1', '::1', '[::1]', '::ffff:127.0.0.1']);
const originalConnect = Socket.prototype.connect;

Socket.prototype.connect = function (...args) {
  // net.connect passes a normalized pair; Socket.connect also accepts the raw forms.
  const [target, hostname] = Array.isArray(args[0]) ? args[0] : args;
  const options = target && typeof target === 'object' ? target : null;
  const localIpc = options ? options.path != null : typeof target === 'string' && !/^\d+$/.test(target);
  const host = options ? options.host ?? 'localhost' : typeof hostname === 'string' ? hostname : 'localhost';
  if (!localIpc && !loopback.has(String(host).toLowerCase())) {
    const message = 'Node network denied: ' + JSON.stringify(host);
    appendFileSync(report, message + '\n');
    throw new Error(message);
  }
  return Reflect.apply(originalConnect, this, args);
};
