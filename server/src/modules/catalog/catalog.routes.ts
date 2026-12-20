import { Router } from 'express';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const dataDir = resolve(import.meta.dirname, '../../../../docs/data');

function readCatalog(fileName: string): unknown {
  const content = readFileSync(join(dataDir, fileName), 'utf8');
  return JSON.parse(content);
}

export const catalogRouter = Router();

catalogRouter.get('/heroes', (_req, res) => {
  res.json(readCatalog('heroes.json'));
});

catalogRouter.get('/olympians', (_req, res) => {
  res.json(readCatalog('olympians.json'));
});
