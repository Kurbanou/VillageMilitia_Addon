import { world, system } from "@minecraft/server";

const VILLAGER_ID = "minecraft:villager_v2";
const GUARD_ID = "custom:villager_guard";
const RADIUS = 50;
const INVIS_DURATION = 6000;
const SPAWN_OFFSET = 2;

let isCooldown = false;

world.afterEvents.playerInteractWithBlock.subscribe((event) => {
  const { block, player, isFirstEvent } = event;
  if (!isFirstEvent || block.typeId !== "minecraft:bell") return;

  const dimension = block.dimension;
  const bellLoc = block.location;

  if (isCooldown) {
    const aliveGuards = dimension.getEntities({
      type: GUARD_ID,
      location: bellLoc,
      maxDistance: RADIUS,
    });

    if (aliveGuards.length > 0) {
      player.sendMessage("§cСтража уже работает!");
    } else {
      player.sendMessage("§cПотерпите, подмога в пути!");
    }
    return;
  }

  const villagers = dimension.getEntities({
    type: VILLAGER_ID,
    location: bellLoc,
    maxDistance: RADIUS,
  });

  if (villagers.length === 0) {
    player.sendMessage("§eВ радиусе 50 блоков нет жителей.");
    return;
  }

  isCooldown = true;

  for (const villager of villagers) {
    villager.addEffect("invisibility", INVIS_DURATION, {
      amplifier: 0,
      showParticles: false,
    });
  }

  const count = villagers.length;
  for (let i = 0; i < count; i++) {
    const offsetX = (Math.random() - 0.5) * SPAWN_OFFSET * 2;
    const offsetZ = (Math.random() - 0.5) * SPAWN_OFFSET * 2;
    const spawnLoc = {
      x: bellLoc.x + offsetX,
      y: bellLoc.y + 1,
      z: bellLoc.z + offsetZ,
    };

    try {
      dimension.spawnEntity(GUARD_ID, spawnLoc);
    } catch (e) {
      console.warn("Не удалось заспавнить защитника: " + e);
    }
  }

  player.sendMessage(
    `§6Тревога! ${count} жителей стали невидимыми, ${count} защитников прибыли к колоколу.`,
  );

  system.runTimeout(() => {
    isCooldown = false;
    for (const p of world.getAllPlayers()) {
      p.sendMessage("§aОполчение снова готово к тревоге.");
    }
  }, INVIS_DURATION);
});
