import { run } from "./runtime.mjs";

await run(process.env, { readOnly: true }, async (connector) => {
  const { ok, checks } = await connector.doctor();
  for (const { status, name, detail } of checks)
    console.log(`${status.padEnd(10)} ${name.padEnd(32)} ${detail}`);
  if (!ok) process.exitCode = 1;
});
