'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');

const CONFIG_DIR = path.join(os.homedir(), '.lexisync');
const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json');

function readStore() {
  try {
    return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
  } catch {
    return {};
  }
}

function writeStore(data) {
  fs.mkdirSync(CONFIG_DIR, { recursive: true });
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(data, null, 2) + '\n');
}

function createConfig() {
  return {
    get(key) {
      return readStore()[key];
    },
    set(key, value) {
      const data = readStore();
      data[key] = value;
      writeStore(data);
    },
  };
}

module.exports = { createConfig, CONFIG_FILE };
