// Makes up a writer: the phone, the host or a second writer. Env: WHO (a prefix for the outputs) and BASE (the start of the name).
// Sets output[WHO + "Token"], 32 random bytes as 64 lowercase hex characters
// (src/shared/deviceToken.ts), and output[WHO + "Name"]. Display names are unique across all users on the Worker,
// so a time stamp and random letters keep one run from meeting a name another run took.
// BASE plus the 12-character suffix stays far under the 40-character display-name limit.

declare const WHO: string;
declare const BASE: string;

function random(characters: string, length: number): string {
  let text = "";
  for (let i = 0; i < length; i++) {
    text += characters.charAt(Math.floor(Math.random() * characters.length));
  }

  return text;
}

output[`${WHO}Token`] = random("0123456789abcdef", 64);
output[`${WHO}Name`] = BASE + Date.now().toString(36) + random("abcdefghijklmnopqrstuvwxyz", 4);
