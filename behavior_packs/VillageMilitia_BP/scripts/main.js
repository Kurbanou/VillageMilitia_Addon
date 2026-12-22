import { world, system } from "@minecraft/server";

const VILLAGER_ID = "minecraft:villager_v2";
const GUARD_ID = "custom:villager_guard";
const RADIUS = 50;
const INVIS_DURATION = 6000;
const SPAWN_OFFSET = 2;

world.afterEvents.playerInteractWithBlock.subscribe((event) => {
  const { block, player, isFirstEvent } = event;
  if (!isFirstEvent || block.typeId !== "minecraft:bell") return;

  const dimension = block.dimension;
  const bellLoc = block.location;

  const villagers = dimension.getEntities({
    type: VILLAGER_ID,
    location: bellLoc,
    maxDistance: RADIUS,
  });

  if (villagers.length === 0) {
    player.sendMessage("§eВ радиусе 50 блоков нет жителей.");
    return;
  }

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
});
