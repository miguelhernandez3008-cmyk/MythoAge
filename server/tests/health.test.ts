import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';

describe('Olympus Reborn Server — Base Endpoints', () => {
  const app = createApp({
    healthChecker: async () => ({ postgres: 'up', redis: 'up' })
  });

  it('GET /health responde 200 cuando Postgres y Redis están activos', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.dependencies).toEqual({ postgres: 'up', redis: 'up' });
  });

  it('GET /health responde 503 en modo degradado si falla una dependencia', async () => {
    const degradedApp = createApp({
      healthChecker: async () => ({ postgres: 'down', redis: 'up' })
    });
    const res = await request(degradedApp).get('/health');
    expect(res.status).toBe(503);
    expect(res.body.status).toBe('degraded');
  });

  it('GET /api/v1/catalog/heroes devuelve los 6 héroes oficiales', async () => {
    const res = await request(app).get('/api/v1/catalog/heroes');
    expect(res.status).toBe(200);
    expect(res.body.heroes).toHaveLength(6);
    const ids = res.body.heroes.map((h: { heroId: string }) => h.heroId);
    expect(ids).toEqual(['heracles', 'aquiles', 'perseo', 'teseo', 'odiseo', 'jason']);
  });

  it('GET /api/v1/catalog/olympians devuelve los 12 dioses olímpicos', async () => {
    const res = await request(app).get('/api/v1/catalog/olympians');
    expect(res.status).toBe(200);
    expect(res.body.olympians).toHaveLength(12);
  });
});
