'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');

const CONFIG_DIR = path.join(os.homedir(), '.lexisync');
const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json');

function readStore(file = CONFIG_FILE) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
}

function writeStore(data, file = CONFIG_FILE, dir = CONFIG_DIR) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
}

function createConfig(opts = {}) {
  const file = opts.file || CONFIG_FILE;
  const dir = opts.dir || CONFIG_DIR;
  return {
    get(key) {
      return readStore(file)[key];
    },
    set(key, value) {
      const data = readStore(file);
      data[key] = value;
      writeStore(data, file, dir);
    },
  };
}

module.exports = { createConfig, CONFIG_FILE, CONFIG_DIR, readStore, writeStore };
