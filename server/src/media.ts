// Imagens de demonstração dos exercícios.
// Fonte: Free Exercise DB (domínio público / Unlicense) — github.com/yuhonas/free-exercise-db
// Cada exercício tem 2 fotos (posição inicial e final). O servidor baixa na primeira vez e guarda em data/media.
import fs from "node:fs";
import path from "node:path";
import type { Request, Response } from "express";
import { MEDIA_DIR } from "./db.js";

const SOURCE = "https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/exercises";

const REF: Record<string, string> = {
  "puxada-aberta": "Wide-Grip_Lat_Pulldown", "barra-fixa": "Pullups", "puxada-neutra": "V-Bar_Pulldown",
  "remada-curvada": "Bent_Over_Barbell_Row", "remada-unilateral": "One-Arm_Dumbbell_Row", "remada-baixa": "Seated_Cable_Rows",
  "pullover-polia": "Straight-Arm_Pulldown", "encolhimento": "Dumbbell_Shrug",
  "supino-inclinado-halter": "Incline_Dumbbell_Press", "supino-reto": "Barbell_Bench_Press_-_Medium_Grip",
  "supino-reto-halter": "Dumbbell_Bench_Press", "chest-press": "Leverage_Chest_Press", "supino-smith": "Smith_Machine_Bench_Press",
  "supino-inclinado-maquina": "Leverage_Incline_Chest_Press", "supino-smith-inclinado": "Smith_Machine_Incline_Bench_Press",
  "crucifixo-polia": "Cable_Crossover", "crossover": "Cable_Crossover", "crucifixo-maquina": "Butterfly",
  "desenvolvimento-halter": "Dumbbell_Shoulder_Press", "desenvolvimento-maquina": "Leverage_Shoulder_Press",
  "elevacao-lateral": "Side_Lateral_Raise", "elevacao-lateral-polia": "Cable_Seated_Lateral_Raise",
  "elevacao-lateral-maquina": "Seated_Side_Lateral_Raise", "crucifixo-inverso": "Reverse_Flyes", "face-pull": "Face_Pull",
  "rosca-direta": "Barbell_Curl", "rosca-martelo": "Hammer_Curls", "rosca-scott": "Preacher_Curl",
  "triceps-corda": "Triceps_Pushdown_-_Rope_Attachment", "triceps-frances": "Standing_Dumbbell_Triceps_Extension",
  "triceps-barra": "Triceps_Pushdown", "agachamento": "Barbell_Squat", "leg-press": "Leg_Press", "hack": "Hack_Squat",
  "stiff": "Stiff-Legged_Barbell_Deadlift", "cadeira-extensora": "Leg_Extensions", "mesa-flexora": "Lying_Leg_Curls",
  "panturrilha": "Standing_Calf_Raises", "agachamento-goblet": "Goblet_Squat", "afundo-bulgaro": "Split_Squat_with_Dumbbells",
  "elevacao-pelvica": "Barbell_Hip_Thrust", "flexao": "Pushups", "abdominal-polia": "Cable_Crunch", "prancha": "Plank",
  "elevacao-pernas": "Hanging_Leg_Raise",
};

/** Imagens (caminhos relativos ao servidor) e vídeo de um exercício. */
export function mediaFor(id: string, name: string, videoId?: string | null) {
  return {
    images: REF[id] ? [`/media/exercises/${id}/0.jpg`, `/media/exercises/${id}/1.jpg`] : [],
    video_id: videoId ?? null,
    video_url: videoId
      ? `https://www.youtube.com/watch?v=${videoId}`
      : `https://www.youtube.com/results?search_query=${encodeURIComponent(`${name} execução correta`)}`,
  };
}

const pending = new Map<string, Promise<boolean>>();

async function ensure(id: string, n: string, file: string): Promise<boolean> {
  if (fs.existsSync(file)) return true;
  const key = `${id}/${n}`;
  if (!pending.has(key)) {
    pending.set(key, (async () => {
      try {
        const r = await fetch(`${SOURCE}/${REF[id]}/${n}.jpg`);
        if (!r.ok) return false;
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
        return true;
      } catch { return false; } finally { pending.delete(key); }
    })());
  }
  return pending.get(key)!;
}

export async function serveMedia(req: Request, res: Response) {
  const id = String(req.params.id);
  const n = String(req.params.n);
  if (!REF[id] || !/^[01]$/.test(n)) return res.status(404).end();
  const file = path.join(MEDIA_DIR, id, `${n}.jpg`);
  if (!(await ensure(id, n, file))) return res.status(502).json({ error: "Não consegui baixar a imagem agora." });
  res.set("Cache-Control", "public, max-age=604800");
  res.sendFile(file);
}
