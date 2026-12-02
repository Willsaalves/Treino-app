// Redefine a senha de uma conta (uso do administrador, rodando no PC do servidor).
// Uso (na pasta server):  npx tsx src/redefinir-senha.ts email@exemplo.com [nova-senha]
// Sem nova senha, gera uma aleatória. Encerra as sessões abertas da conta (precisa entrar de novo).
import crypto from "node:crypto";
import { db } from "./db.js";
import { hashPassword } from "./auth.js";

const email = String(process.argv[2] ?? "").trim().toLowerCase();
if (!email) {
  console.error("Uso: npx tsx src/redefinir-senha.ts email@exemplo.com [nova-senha]");
  process.exit(1);
}
const user = db.prepare("SELECT id, name FROM users WHERE email = ?").get(email) as { id: number; name: string } | undefined;
if (!user) {
  console.error(`Nenhuma conta com o e-mail ${email}.`);
  process.exit(1);
}
// Senha aleatória fácil de digitar no celular: só minúsculas e números, sem os que se confundem (l, 1, i, o, 0)
const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
const password = process.argv[3] ?? Array.from(crypto.randomBytes(10), (b) => ALPHABET[b % ALPHABET.length]).join("");
if (password.length < 6) {
  console.error("A senha precisa ter pelo menos 6 caracteres.");
  process.exit(1);
}
db.transaction(() => {
  db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(hashPassword(password), user.id);
  db.prepare("DELETE FROM sessions WHERE user_id = ?").run(user.id);
})();
console.log(`Senha de ${user.name} (${email}) redefinida.`);
console.log(`Nova senha: ${password}`);
