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

catalogRouter.get('/progression', (_req, res) => {
  res.json(readCatalog('progression.json'));
});

catalogRouter.get('/items', (_req, res) => {
  res.json(readCatalog('items.json'));
});

catalogRouter.get('/bestiary', (_req, res) => {
  res.json(readCatalog('bestiary-act1.json'));
});

catalogRouter.get('/bestiary/act1', (_req, res) => {
  res.json(readCatalog('bestiary-act1.json'));
});

catalogRouter.get('/bestiary/act2', (_req, res) => {
  res.json(readCatalog('bestiary-act2.json'));
});

catalogRouter.get('/bestiary/act3', (_req, res) => {
  res.json(readCatalog('bestiary-act3.json'));
});

catalogRouter.get('/endings', (_req, res) => {
  res.json(readCatalog('endings.json'));
});

catalogRouter.get('/localization/act1', (_req, res) => {
  res.json(readCatalog('localization-act1.json'));
});

catalogRouter.get('/localization/act2', (_req, res) => {
  res.json(readCatalog('localization-act2.json'));
});

catalogRouter.get('/localization/act3', (_req, res) => {
  res.json(readCatalog('localization-act3.json'));
});

catalogRouter.get('/store', (_req, res) => {
  res.json(readCatalog('billing-products.json'));
});
