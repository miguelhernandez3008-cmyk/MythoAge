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
for (const schemaFile of [
  'moiras-tree.schema.json',
  'save-sync.schema.json',
  'progression-combat.schema.json',
  'coop-factions.schema.json',
  'billing-parental.schema.json'
]) {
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
const expectedHeroAbilities = new Set();
const expectedHeroBranches = new Set();

if (heroesData) {
  if (!Array.isArray(heroesData.heroes) || heroesData.heroes.length !== 6) {
    errors.push('heroes.json debe contener exactamente 6 héroes jugables (RF-001).');
  } else {
    for (const hero of heroesData.heroes) {
      validHeroIds.add(hero.heroId);
      if (!Array.isArray(hero.skillBranches) || hero.skillBranches.length !== 3) {
        errors.push(`Héroe ${hero.heroId} debe tener exactamente 3 ramas de habilidades (RF-013).`);
      } else {
        for (const b of hero.skillBranches) expectedHeroBranches.add(`${hero.heroId}:${b}`);
      }
      if (!Array.isArray(hero.abilities) || hero.abilities.length !== 4) {
        errors.push(`Héroe ${hero.heroId} debe tener exactamente 4 habilidades (RF-010).`);
      } else {
        for (const a of hero.abilities) expectedHeroAbilities.add(`${hero.heroId}:${a}`);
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

// 4. Validar progresión RPG, habilidades (24) y ramas de talentos (18)
const progressionData = loadJson(join(dataDir, 'progression.json'));
if (progressionData) {
  if (progressionData.maxLevel !== 50) {
    errors.push('progression.json: maxLevel debe ser 50 (RF-013).');
  }
  const foundAbilities = new Set();
  for (const ab of progressionData.abilities ?? []) {
    foundAbilities.add(`${ab.heroId}:${ab.abilityId}`);
  }
  for (const reqAb of expectedHeroAbilities) {
    if (!foundAbilities.has(reqAb)) {
      errors.push(`progression.json: falta definición de habilidad "${reqAb}" declarada en heroes.json.`);
    }
  }

  const foundBranches = new Set();
  for (const br of progressionData.skillBranches ?? []) {
    foundBranches.add(`${br.heroId}:${br.branchId}`);
    if (!Array.isArray(br.nodes) || br.nodes.length < 3) {
      errors.push(`progression.json: rama "${br.branchId}" requiere al menos 3 tiers.`);
    }
  }
  for (const reqBr of expectedHeroBranches) {
    if (!foundBranches.has(reqBr)) {
      errors.push(`progression.json: falta rama de talento "${reqBr}" declarada en heroes.json.`);
    }
  }
}

// 5. Validar catálogo de ítems y bestiario del Acto I
const itemsData = loadJson(join(dataDir, 'items.json'));
const validItemIds = new Set();
const validRarities = new Set(['comun', 'raro', 'epico', 'legendario', 'divino']);
if (itemsData) {
  for (const item of itemsData.items ?? []) {
    if (validItemIds.has(item.itemId)) {
      errors.push(`items.json: itemId duplicado "${item.itemId}".`);
    }
    validItemIds.add(item.itemId);
    if (!validRarities.has(item.rarity)) {
      errors.push(`items.json: rareza inválida "${item.rarity}" en "${item.itemId}".`);
    }
  }
}

const bestiaryFiles = ['bestiary-act1.json', 'bestiary-act2.json', 'bestiary-act3.json'];
let totalBosses = 0;
let totalEnemies = 0;
for (const bestiaryFile of bestiaryFiles) {
  const bestiaryData = loadJson(join(dataDir, bestiaryFile));
  if (!bestiaryData) continue;

  for (const enemy of bestiaryData.enemies ?? []) {
    totalEnemies++;
    for (const drop of enemy.drops ?? []) {
      if (!validItemIds.has(drop.itemId)) {
        errors.push(`${bestiaryFile}: enemigo "${enemy.enemyId}" referencia drop inexistente "${drop.itemId}".`);
      }
    }
  }
  for (const boss of bestiaryData.bosses ?? []) {
    totalBosses++;
    if (!validItemIds.has(boss.guaranteedDropItemId)) {
      errors.push(`${bestiaryFile}: jefe "${boss.bossId}" referencia drop inexistente "${boss.guaranteedDropItemId}".`);
    }
    if (!Array.isArray(boss.phases) || boss.phases.length < 2) {
      errors.push(`${bestiaryFile}: jefe "${boss.bossId}" debe tener al menos 2 fases.`);
    }
  }
}

// 6. Validar catálogo de los 12 finales oficiales v1.0 (ADR-001)
const endingsData = loadJson(join(dataDir, 'endings.json'));
const validEndingIds = new Set();
if (endingsData) {
  if (!Array.isArray(endingsData.endings) || endingsData.endings.length !== 12) {
    errors.push('endings.json debe contener exactamente 12 finales únicos para v1.0 (ADR-001).');
  } else {
    for (const ending of endingsData.endings) {
      if (validEndingIds.has(ending.endingId)) {
        errors.push(`endings.json: endingId duplicado "${ending.endingId}".`);
      }
      validEndingIds.add(ending.endingId);
      for (const lang of ['es', 'en', 'pt']) {
        if (!ending.title?.[lang] || !ending.summary?.[lang]) {
          errors.push(`endings.json: final "${ending.endingId}" incompleto en idioma "${lang}".`);
        }
      }
    }
  }
}

// 7. Cargar tablas de localización Actos I-III (ES/EN/PT)
const localizationEntries = {};
for (const locFile of ['localization-act1.json', 'localization-act2.json', 'localization-act3.json']) {
  const locData = loadJson(join(dataDir, locFile));
  if (locData?.entries) {
    Object.assign(localizationEntries, locData.entries);
  }
}

function requireLocalizedKey(file, key) {
  const entry = localizationEntries[key];
  if (!entry) {
    errors.push(`${file}: clave de localización faltante "${key}" en localization-act1..3.json.`);
    return;
  }
  for (const lang of ['es', 'en', 'pt']) {
    if (typeof entry[lang] !== 'string' || entry[lang].trim().length === 0) {
      errors.push(`${file}: clave "${key}" sin traducción para idioma "${lang}".`);
    }
  }
}

// 8. Validar todos los árboles narrativos *.moiras.json (integridad de grafo BFS + localización)
const moirasFiles = readdirSync(dataDir).filter((f) => f.endsWith('.moiras.json'));
for (const file of moirasFiles) {
  const filePath = join(dataDir, file);
  const tree = loadJson(filePath);
  if (!tree) continue;

  const nodeMap = new Map();
  for (const node of tree.nodes ?? []) {
    if (nodeMap.has(node.nodeId)) {
      errors.push(`${file}: nodeId duplicado "${node.nodeId}"`);
    }
    nodeMap.set(node.nodeId, node);
  }

  if (!nodeMap.has(tree.entryNodeId)) {
    errors.push(`${file}: entryNodeId "${tree.entryNodeId}" no existe en nodes.`);
  }

  for (const node of tree.nodes ?? []) {
    requireLocalizedKey(file, node.speakerKey);
    requireLocalizedKey(file, node.dialogueKey);

    if (!Array.isArray(node.options) || node.options.length === 0) {
      errors.push(`${file}: nodo "${node.nodeId}" es un callejón sin opciones de salida.`);
    }

    if (node.type === 'critical_decision' && (!Array.isArray(node.options) || node.options.length < 3)) {
      errors.push(`${file}: nodo crítico "${node.nodeId}" requiere mínimo 3 opciones (RF-002).`);
    }

    for (const opt of node.options ?? []) {
      requireLocalizedKey(file, opt.textKey);

      if (opt.nextNodeId !== null && !nodeMap.has(opt.nextNodeId)) {
        errors.push(`${file}: opción "${opt.optionId}" apunta a nextNodeId inexistente "${opt.nextNodeId}".`);
      }

      if (opt.consequences?.endingId && !validEndingIds.has(opt.consequences.endingId)) {
        errors.push(
          `${file}: opción "${opt.optionId}" referencia endingId inexistente "${opt.consequences.endingId}".`
        );
      }

      for (const hero of opt.conditions?.allowedHeroes ?? []) {
        if (!validHeroIds.has(hero)) {
          errors.push(`${file}: opción "${opt.optionId}" referencia héroe desconocido "${hero}".`);
        }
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

  // BFS de alcanzabilidad desde entryNodeId para detectar nodos huérfanos
  if (nodeMap.has(tree.entryNodeId)) {
    const visited = new Set([tree.entryNodeId]);
    const queue = [tree.entryNodeId];
    while (queue.length > 0) {
      const currentId = queue.shift();
      const currentNode = nodeMap.get(currentId);
      for (const opt of currentNode?.options ?? []) {
        if (opt.nextNodeId && nodeMap.has(opt.nextNodeId) && !visited.has(opt.nextNodeId)) {
          visited.add(opt.nextNodeId);
          queue.push(opt.nextNodeId);
        }
      }
    }

    for (const nodeId of nodeMap.keys()) {
      if (!visited.has(nodeId)) {
        errors.push(`${file}: nodo huérfano inalcanzable desde "${tree.entryNodeId}": "${nodeId}".`);
      }
    }
  }
}

// 9. Validar catálogo de productos IAP multiplataforma (Google Play, Apple StoreKit 2, Steam)
const billingProductsData = loadJson(join(dataDir, 'billing-products.json'));
const validProductIds = new Set();
const validBillingCategories = new Set(['dlc', 'cosmetic_bundle', 'season_pass', 'currency_pack']);
if (billingProductsData) {
  if (!Array.isArray(billingProductsData.products) || billingProductsData.products.length === 0) {
    errors.push('billing-products.json debe definir al menos 1 producto IAP.');
  } else {
    for (const product of billingProductsData.products) {
      if (validProductIds.has(product.productId)) {
        errors.push(`billing-products.json: productId duplicado "${product.productId}".`);
      }
      validProductIds.add(product.productId);
      if (!validBillingCategories.has(product.category)) {
        errors.push(`billing-products.json: categoría inválida "${product.category}" en "${product.productId}".`);
      }
      if (typeof product.priceCentsUsd !== 'number' || product.priceCentsUsd <= 0) {
        errors.push(`billing-products.json: priceCentsUsd inválido en "${product.productId}".`);
      }
      for (const store of ['google_play', 'apple_storekit', 'steam']) {
        if (typeof product.storeSkus?.[store] !== 'string' || product.storeSkus[store].trim().length === 0) {
          errors.push(`billing-products.json: falta SKU de "${store}" en "${product.productId}".`);
        }
      }
      for (const lang of ['es', 'en', 'pt']) {
        if (!product.title?.[lang] || !product.description?.[lang]) {
          errors.push(`billing-products.json: producto "${product.productId}" incompleto en idioma "${lang}".`);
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
  `✅ Validación exitosa: ${validHeroIds.size} héroes, ${validGodIds.size} dioses, ${validEndingIds.size} finales v1.0, ${validItemIds.size} ítems, ${totalEnemies} enemigos, ${totalBosses} jefes (Actos I-III), ${validProductIds.size} productos IAP y ${moirasFiles.length} árboles Moiras verificados.`
);
