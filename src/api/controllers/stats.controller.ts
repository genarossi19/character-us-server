import type { Request, Response } from "express";
import { z } from "zod";
import User from "../../db/models/User.ts";
import GameHistory from "../../db/models/GameHistory.ts";
import GamePlayer from "../../db/models/GamePlayer.ts";
import { getPlayerCredential } from "../../game/playerCredential.ts";

const statsAttributes = [
  "id",
  "username",
  "games_played",
  "games_won",
  "times_impostor",
  "times_eliminated",
  "impostor_wins",
  "impostor_losses",
  "innocent_wins",
  "innocent_losses",
  "created_at",
];
const publicProfileId = z.uuid();

export async function getPublicPlayerProfile(req: Request, res: Response) {
  res.set("Cache-Control", "no-store");
  const id = publicProfileId.safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ message: "El identificador de jugador no es válido." });

  try {
    const account = await User.findByPk(id.data, {
      attributes: [
        "id", "username", "display_name", "games_played", "games_won", "times_impostor", "times_eliminated",
        "impostor_wins", "impostor_losses", "innocent_wins", "innocent_losses",
      ],
    });
    if (!account) return res.status(404).json({ message: "Jugador no encontrado." });

    const player = account.dataValues;
    return res.json({
      user: {
        id: player.id,
        username: player.username,
        name: player.display_name ?? null,
        games_played: player.games_played,
        games_won: player.games_won,
        times_impostor: player.times_impostor,
        times_eliminated: player.times_eliminated,
        impostor_wins: player.impostor_wins,
        impostor_losses: player.impostor_losses,
        innocent_wins: player.innocent_wins,
        innocent_losses: player.innocent_losses,
      },
      credential: getPlayerCredential(player),
    });
  } catch {
    return res.status(503).json({ message: "No pudimos cargar el perfil del jugador. Intenta nuevamente." });
  }
}

export async function getMyStats(req: Request, res: Response) {
  res.set("Cache-Control", "private, no-store");
  if (!req.user) return res.status(401).json({ message: "Inicia sesión para continuar." });

  try {
    const user = await User.findByPk(req.user.id, { attributes: statsAttributes });
    if (!user) return res.status(404).json({ message: "Usuario no encontrado" });

    return res.json({ user, credential: getPlayerCredential(user.dataValues) });
  } catch (error) {
    console.error("Error al obtener la credencial del jugador:", error);
    return res.status(503).json({ message: "No pudimos cargar tu credencial y tus estadísticas. Intenta nuevamente." });
  }
}

export async function getLeaderboard(req: Request, res: Response) {
  try {
    const limit = Math.min(parseInt(req.query.limit as string) || 10, 50);
    const sort = (req.query.sort as string) || "games_won";

    const validSorts = [
      "games_won",
      "games_played",
      "times_impostor",
      "times_eliminated",
    ];
    const sortField = validSorts.includes(sort) ? sort : "games_won";

    const users = await User.findAll({
      attributes: [
        "id",
        "username",
        "games_played",
        "games_won",
        "times_impostor",
        "times_eliminated",
      ],
      order: [[sortField, "DESC"]],
      limit,
    });

    res.json(users);
  } catch (error) {
    console.error("Error al obtener leaderboard:", error);
    res.status(500).json({ message: "No pudimos cargar el ranking. Intenta nuevamente." });
  }
}

export async function getUserStats(req: Request, res: Response) {
  try {
    const { id } = req.params;

    const user = await User.findByPk(id, {
      attributes: statsAttributes,
    });

    if (!user) {
      return res.status(404).json({ message: "Usuario no encontrado" });
    }

    const recentGames = await GamePlayer.findAll({
      where: { user_id: id },
      include: [{ model: GameHistory, as: "game", attributes: { exclude: ["settings"] } }],
      order: [["created_at", "DESC"]],
      limit: 10,
    });

    res.json({ user, recentGames });
  } catch (error) {
    console.error("Error al obtener estadísticas:", error);
    res.status(500).json({ message: "No pudimos cargar las estadísticas. Intenta nuevamente." });
  }
}
