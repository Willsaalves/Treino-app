// Vídeos de execução dos exercícios (YouTube). Sem imports: é usado pelo seed e pela API.

// Vídeo de execução padrão de cada exercício (YouTube, em português).
// Todos conferidos: existem e permitem ser incorporados em outros apps.
// O usuário pode trocar pelo app; isso fica salvo em exercises.video_id.
export const DEFAULT_VIDEOS: Record<string, string> = {
  "abdominal-polia": "eB-LUPltCfM",
  "afundo-bulgaro": "3FGNTVg4rbg",
  "agachamento": "rM6SDUdl9fs",
  "agachamento-goblet": "DF9sXArkDUw",
  "barra-fixa": "_wH1BwSL_qg",
  "cadeira-extensora": "pJZXbaF-MCM",
  "chest-press": "rfbmQ1os7E8",
  "crossover": "Zbe2qZIeN9o",
  "crucifixo-inverso": "neiVTL2U5Qo",
  "crucifixo-maquina": "zEcIgGm7fxU",
  "crucifixo-polia": "j9dk50rAd1w",
  "desenvolvimento-halter": "IDOZyXHq7aI",
  "desenvolvimento-maquina": "iAdTW8J2ZDk",
  "elevacao-lateral": "gURBTU9VSJg",
  "elevacao-lateral-maquina": "jTtN4KpiRLE",
  "elevacao-lateral-polia": "ze9B6VX4nUs",
  "elevacao-pelvica": "kvmT_ZlgVI0",
  "elevacao-pernas": "lsfYFbfE45o",
  "encolhimento": "rYyBAjehdx0",
  "face-pull": "z4cDN2oTVxQ",
  "flexao": "xgqFpfoQEEs",
  "hack": "4w8gEJq8eAA",
  "leg-press": "waAxlYvtCcI",
  "mesa-flexora": "8Nat6GRiEoc",
  "panturrilha": "qWHH0We_9r0",
  "prancha": "OnVIGDpnMow",
  "pullover-polia": "teTtaiZG4rM",
  "puxada-aberta": "yp14vDyCUJA",
  "puxada-neutra": "4nKSS0bS-_A",
  "remada-baixa": "C9N2sCdAWJ8",
  "remada-curvada": "VJHBEy2duVc",
  "remada-unilateral": "VoGNKTI5wG8",
  "rosca-direta": "yopIHJ-jr3w",
  "rosca-martelo": "UZCzZJ0_2jg",
  "rosca-scott": "zaAx8tPX64k",
  "stiff": "iN3O5U_Ujxc",
  "supino-inclinado-halter": "G-i3jMIbDmo",
  "supino-inclinado-maquina": "-jMrp_24tsg",
  "supino-reto": "vIGvt-vgrvY",
  "supino-reto-halter": "fbupGf-T4KM",
  "supino-smith": "I9dUhe2W0YQ",
  "supino-smith-inclinado": "HdI6iAqZC1I",
  "triceps-barra": "NE3cBDwdFL8",
  "triceps-corda": "7le1JRUUagM",
  "triceps-frances": "gB-QMYMlHLs",
};

/** Extrai o ID de um link do YouTube (watch, youtu.be, shorts, embed) ou aceita o próprio ID. */
export function parseYouTubeId(input: string): string | null {
  const s = input.trim();
  if (/^[\w-]{11}$/.test(s)) return s;
  const m = s.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([\w-]{11})/);
  return m ? m[1] : null;
}
