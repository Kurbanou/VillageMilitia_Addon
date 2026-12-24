import { world, system } from "@minecraft/server";

const VILLAGER_ID = "minecraft:villager_v2";
const GUARD_ID = "custom:villager_guard";
const RADIUS = 50;
const VILLAGE_RADIUS = 64;
const INVIS_DURATION = 6000;
const COOLDOWN_MS = INVIS_DURATION * 50; // 6000 тиков × 50 мс = 5 мин
const SPAWN_OFFSET = 2;
const STORAGE_KEY = "bellVillageCooldowns";

// ---------- Персистентность кулдаунов ----------

function loadCooldowns() {
  const raw = world.getDynamicProperty(STORAGE_KEY);
  if (typeof raw !== "string") return new Map();
  try {
    return new Map(JSON.parse(raw));
  } catch {
    return new Map();
  }
}

function saveCooldowns(map) {
  // чистим устаревшие записи, чтобы Map не рос бесконечно
  const now = Date.now();
  const cleaned = new Map();
  for (const [key, entry] of map) {
    if (entry.until > now) cleaned.set(key, entry);
  }
  world.setDynamicProperty(STORAGE_KEY, JSON.stringify([...cleaned]));
  // синхронизируем in-memory Map с очищенной версией
  map.clear();
  for (const [key, entry] of cleaned) map.set(key, entry);
}

const cooldowns = loadCooldowns();

// ---------- Кластеризация колоколов по деревне ----------

function findOrCreateVillageKey(dimension, bellLoc) {
  const r2 = VILLAGE_RADIUS * VILLAGE_RADIUS;
  for (const [key, e] of cooldowns) {
    if (e.dimension !== dimension.id) continue;
    const dx = e.x - bellLoc.x;
    const dy = e.y - bellLoc.y;
    const dz = e.z - bellLoc.z;
    if (dx * dx + dy * dy + dz * dz <= r2) return key;
  }
  return `${dimension.id}:${bellLoc.x}:${bellLoc.y}:${bellLoc.z}`;
}

// ---------- Обработчик колокола ----------

world.afterEvents.playerInteractWithBlock.subscribe((event) => {
  const { block, player, isFirstEvent } = event;
  if (!isFirstEvent || block.typeId !== "minecraft:bell") return;

  const dimension = block.dimension;
  const bellLoc = block.location;

  const key = findOrCreateVillageKey(dimension, bellLoc);
  const now = Date.now();
  const entry = cooldowns.get(key);
  const until = entry?.until ?? 0;

  // Стража в радиусе колокола — нужна для выбора сообщения
  const aliveGuards = dimension.getEntities({
    type: GUARD_ID,
    location: bellLoc,
    maxDistance: RADIUS,
  });

  // Кулдаун активен — ждём, даже если стража погибла (вариант A)
  if (now < until) {
    player.sendMessage(
      aliveGuards.length > 0
        ? "§cСтража уже работает!"
        : "§cПотерпите, подмога в пути!",
    );
    return;
  }

  // Живые жители в радиусе
  const villagers = dimension
    .getEntities({
      type: VILLAGER_ID,
      location: bellLoc,
      maxDistance: RADIUS,
    })
    .filter((v) => v.isValid());

  if (villagers.length === 0) {
    player.sendMessage("§eВ радиусе 50 блоков нет жителей.");
    return;
  }

  // Удаляем только стражей в радиусе колокола.
  // Убежавшие дальше RADIUS считаются «дезертирами» и не трогаются —
  // они не выполняют функцию стражи у колокола.
  for (const g of aliveGuards) {
    try {
      g.remove();
    } catch (e) {
      console.warn("Не удалось удалить стража: " + e);
    }
  }

  // Невидимость жителям
  for (const v of villagers) {
    v.addEffect("invisibility", INVIS_DURATION, {
      amplifier: 0,
      showParticles: false,
    });
  }

  // Спавн новых — по числу живых жителей
  let spawned = 0;
  for (let i = 0; i < villagers.length; i++) {
    const offsetX = (Math.random() - 0.5) * SPAWN_OFFSET * 2;
    const offsetZ = (Math.random() - 0.5) * SPAWN_OFFSET * 2;
    const spawnLoc = {
      x: bellLoc.x + offsetX,
      y: bellLoc.y + 1,
      z: bellLoc.z + offsetZ,
    };
    try {
      dimension.spawnEntity(GUARD_ID, spawnLoc);
      spawned++;
    } catch (e) {
      console.warn("Не удалось заспавнить защитника: " + e);
    }
  }

  // Кулдаун деревни
  cooldowns.set(key, {
    dimension: dimension.id,
    x: bellLoc.x,
    y: bellLoc.y,
    z: bellLoc.z,
    until: now + COOLDOWN_MS,
  });
  saveCooldowns(cooldowns);

  player.sendMessage(
    `§6Тревога! ${villagers.length} жителей стали невидимыми, ${spawned} защитников прибыли к колоколу.`,
  );

  // Уведомление о сбросе — только игрокам рядом с этим колоколом
  system.runTimeout(() => {
    const nearby = dimension.getPlayers({
      location: bellLoc,
      maxDistance: RADIUS,
    });
    for (const p of nearby) {
      p.sendMessage("§aОполчение снова готово к тревоге.");
    }
  }, INVIS_DURATION);
});
