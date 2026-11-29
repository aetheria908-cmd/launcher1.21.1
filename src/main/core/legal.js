'use strict';
// Aviso legal y consentimiento. El texto vive en config/legal.json; al cambiar "version" se vuelve a pedir la aceptación.
const fs = require('fs');
const path = require('path');
let doc = null;

function load(appDir) { doc = JSON.parse(fs.readFileSync(path.join(appDir, 'config', 'legal.json'), 'utf8')); return doc; }
const get = () => doc;
const consented = (settings) => !!(doc && settings && settings.consent && settings.consent.version === doc.version);

module.exports = { load, get, consented };
