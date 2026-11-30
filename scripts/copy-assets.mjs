#!/usr/bin/env node
// Copies flag SVGs (flag-icons, MIT) into public/flags so they are served locally
// (emoji flags do not render on Windows projectors).
import { cpSync, mkdirSync, existsSync } from 'node:fs';
const src = 'node_modules/flag-icons/flags/4x3';
if (existsSync(src)) { mkdirSync('public/flags', { recursive: true }); cpSync(src, 'public/flags', { recursive: true }); console.log('flags copied'); }
