import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const rootDir = resolve(import.meta.dirname, '..');
const dataDir = join(rootDir, 'docs', 'data');
const schemasDir = join(rootDir, 'docs', 'schemas');

const errors = [];

function loadJson(filePath) {
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'));
  } catch (err) {
    errors.push(`JSON inválido en ${filePath}: ${err.message}`);
    return null;
  }
}

// 1. Verificar que los esquemas JSON sean válidos
for (const schemaFile of ['moiras-tree.schema.json', 'save-sync.schema.json']) {
  loadJson(join(schemasDir, schemaFile));
}

// 2. Validar catálogo de 12 dioses olímpicos
const olympiansData = loadJson(join(dataDir, 'olympians.json'));
const validGodIds = new Set();
if (olympiansData) {
  if (!Array.isArray(olympiansData.olympians) || olympiansData.olympians.length !== 12) {
    errors.push('olympians.json debe contener exactamente 12 dioses olímpicos (RF-003).');
  } else {
    for (const god of olympiansData.olympians) {
      if (!god.godId) errors.push('Dios sin godId en olympians.json');
      validGodIds.add(god.godId);
    }
  }
}

// 3. Validar catálogo de 6 héroes
const heroesData = loadJson(join(dataDir, 'heroes.json'));
const validHeroIds = new Set();
if (heroesData) {
  if (!Array.isArray(heroesData.heroes) || heroesData.heroes.length !== 6) {
    errors.push('heroes.json debe contener exactamente 6 héroes jugables (RF-001).');
  } else {
    for (const hero of heroesData.heroes) {
      validHeroIds.add(hero.heroId);
      if (!Array.isArray(hero.skillBranches) || hero.skillBranches.length !== 3) {
        errors.push(`Héroe ${hero.heroId} debe tener exactamente 3 ramas de habilidades (RF-013).`);
      }
      if (!Array.isArray(hero.abilities) || hero.abilities.length !== 4) {
        errors.push(`Héroe ${hero.heroId} debe tener exactamente 4 habilidades (RF-010).`);
      }
      for (const stat of ['ATK', 'DEF', 'AGI', 'INT', 'DIV']) {
        if (typeof hero.baseStats?.[stat] !== 'number' || hero.baseStats[stat] < 1) {
          errors.push(`Héroe ${hero.heroId} tiene stat inválido: ${stat}`);
        }
      }
      if (validGodIds.size > 0 && !validGodIds.has(hero.patronGod)) {
        errors.push(`Héroe ${hero.heroId} referencia un patronGod desconocido: ${hero.patronGod}`);
      }
    }
  }
}

// 4. Validar todos los árboles narrativos *.moiras.json
const moirasFiles = readdirSync(dataDir).filter((f) => f.endsWith('.moiras.json'));
for (const file of moirasFiles) {
  const filePath = join(dataDir, file);
  const tree = loadJson(filePath);
  if (!tree) continue;

  const nodeIds = new Set();
  for (const node of tree.nodes ?? []) {
    if (nodeIds.has(node.nodeId)) {
      errors.push(`${file}: nodeId duplicado "${node.nodeId}"`);
    }
    nodeIds.add(node.nodeId);
  }

  if (!nodeIds.has(tree.entryNodeId)) {
    errors.push(`${file}: entryNodeId "${tree.entryNodeId}" no existe en nodes.`);
  }

  for (const node of tree.nodes ?? []) {
    if (node.type === 'critical_decision' && (!Array.isArray(node.options) || node.options.length < 3)) {
      errors.push(`${file}: nodo crítico "${node.nodeId}" requiere mínimo 3 opciones (RF-002).`);
    }
    for (const opt of node.options ?? []) {
      if (opt.nextNodeId !== null && !nodeIds.has(opt.nextNodeId)) {
        errors.push(`${file}: opción "${opt.optionId}" apunta a nextNodeId inexistente "${opt.nextNodeId}".`);
      }
      const repDelta = opt.consequences?.godReputationDelta ?? {};
      for (const [godId, delta] of Object.entries(repDelta)) {
        if (!validGodIds.has(godId)) {
          errors.push(`${file}: opción "${opt.optionId}" referencia dios desconocido "${godId}".`);
        }
        if (typeof delta !== 'number' || delta < -100 || delta > 100) {
          errors.push(`${file}: delta de reputación fuera de rango en "${opt.optionId}" para "${godId}".`);
        }
      }
    }
  }
}

if (errors.length > 0) {
  console.error('❌ Validación de esquemas y datos fallida:');
  for (const err of errors) console.error(`  - ${err}`);
  process.exit(1);
}

console.log(
  `✅ Validación exitosa: ${validHeroIds.size} héroes, ${validGodIds.size} dioses olímpicos, ${moirasFiles.length} árbol(es) Moiras verificados.`
);
