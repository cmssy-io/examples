import { fileURLToPath } from "node:url";
import {
  connectCmssy,
  createConnector,
  describeError,
  openJournal,
  openMarketplace,
  readConfig,
} from "../src/index.mjs";

export async function run(env, { readOnly = false }, work) {
  process.umask(0o077);
  let journal;
  try {
    const config = readConfig(env);
    const dir = fileURLToPath(
      new URL(`../.state/${config.scope.slice(0, 16)}/`, import.meta.url),
    );
    const cmssy = await connectCmssy(config);
    journal = openJournal({ dir, scope: config.scope, readOnly });
    const marketplace = openMarketplace({ dir, scope: config.scope, readOnly });
    const connector = createConnector({ cmssy, marketplace, journal, config });
    if (!readOnly) await connector.verifyAccount();
    return await work(connector);
  } catch (error) {
    console.error(describeError(error, [env.CMSSY_TOKEN]));
    process.exitCode = 1;
  } finally {
    journal?.close();
  }
}
