import { world, system } from "@minecraft/server";

const VILLAGER_ID = "minecraft:villager_v2";
const GUARD_ID = "custom:villager_guard";
const RADIUS = 50;
const VILLAGE_RADIUS = 64;
const INVIS_DURATION = 6000; // 5 минут (6000 тиков)
const COOLDOWN_MS = INVIS_DURATION * 50;
const SPAWN_OFFSET = 2;
const STORAGE_KEY = "bellVillageCooldowns";

const cooldowns = new Map();
let isLoaded = false;

// ---------- Персистентность кулдаунов ----------

function loadCooldowns() {
  try {
    const raw = world.getDynamicProperty(STORAGE_KEY);
    if (typeof raw === "string") {
      const parsed = JSON.parse(raw);
      const now = Date.now();
      for (const [key, entry] of parsed) {
        if (entry.until > now) {
          cooldowns.set(key, entry);
        }
      }
    }
  } catch (e) {
    console.warn("Ошибка загрузки кулдаунов колокола: " + e);
  }
  isLoaded = true;
}

function saveCooldowns() {
  const now = Date.now();
  const cleaned = [];
  for (const [key, entry] of cooldowns) {
    if (entry.until > now) {
      cleaned.push([key, entry]);
    } else {
      cooldowns.delete(key);
    }
  }
  try {
    world.setDynamicProperty(STORAGE_KEY, JSON.stringify(cleaned));
  } catch (e) {
    console.warn("Ошибка сохранения кулдаунов колокола: " + e);
  }
}

// Загружаем данные только после полной инициализации мира
system.run(() => {
  loadCooldowns();
});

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
  const { block, player } = event;
  if (!block || block.typeId !== "minecraft:bell") return;

  // Если мир ещё не прогрузил свойства, загружаем принудительно
  if (!isLoaded) loadCooldowns();

  const dimension = block.dimension;
  const bellLoc = block.location;
  const key = findOrCreateVillageKey(dimension, bellLoc);
  const now = Date.now();
  const entry = cooldowns.get(key);
  const until = entry?.until ?? 0;

  const aliveGuards = dimension.getEntities({
    type: GUARD_ID,
    location: bellLoc,
    maxDistance: RADIUS,
  });

  // Проверка кулдауна (также блокирует двойное срабатывание события клика)
  if (now < until) {
    // Игнорируем спам сообщений в первую секунду после активации
    if (now - (until - COOLDOWN_MS) < 1000) return;

    player.sendMessage(
      aliveGuards.length > 0
        ? "§cСтража уже работает!"
        : "§cПотерпите, подмога в пути!",
    );
    return;
  }

  // Поиск живых жителей в радиусе
  const villagers = dimension.getEntities({
    type: VILLAGER_ID,
    location: bellLoc,
    maxDistance: RADIUS,
  });

  if (villagers.length === 0) {
    player.sendMessage("§eВ радиусе 50 блоков нет жителей.");
    return;
  }

  // Сразу ставим кулдаун, чтобы второе событие клика в тот же тик не прошло дальше
  cooldowns.set(key, {
    dimension: dimension.id,
    x: bellLoc.x,
    y: bellLoc.y,
    z: bellLoc.z,
    until: now + COOLDOWN_MS,
  });
  saveCooldowns();

  // Удаляем старых стражей в радиусе колокола
  for (const g of aliveGuards) {
    try {
      g.remove();
    } catch (e) {
      console.warn("Не удалось удалить стража: " + e);
    }
  }

  // Накладываем невидимость на жителей
  for (const v of villagers) {
    try {
      v.addEffect("invisibility", INVIS_DURATION, {
        amplifier: 0,
        showParticles: false,
      });
    } catch (e) {
      console.warn("Не удалось выдать эффект жителю: " + e);
    }
  }

  // Спавним защитников по числу жителей (+0.5 для центрирования на блоке)
  let spawned = 0;
  for (let i = 0; i < villagers.length; i++) {
    const offsetX = (Math.random() - 0.5) * SPAWN_OFFSET * 2;
    const offsetZ = (Math.random() - 0.5) * SPAWN_OFFSET * 2;
    const spawnLoc = {
      x: bellLoc.x + 0.5 + offsetX,
      y: bellLoc.y + 1,
      z: bellLoc.z + 0.5 + offsetZ,
    };
    try {
      dimension.spawnEntity(GUARD_ID, spawnLoc);
      spawned++;
    } catch (e) {
      console.warn("Не удалось заспавнить защитника: " + e);
    }
  }

  player.sendMessage(
    `§6Тревога! ${villagers.length} жителей стали невидимыми, ${spawned} защитников прибыли к колоколу.`,
  );

  // Уведомление об окончании перезарядки
  system.runTimeout(() => {
    try {
      const nearby = dimension.getPlayers({
        location: bellLoc,
        maxDistance: RADIUS,
      });
      for (const p of nearby) {
        p.sendMessage("§aОполчение снова готово к тревоге.");
      }
    } catch {
      // Игрок или чанк могли выгрузиться за 5 минут
    }
  }, INVIS_DURATION);
});
