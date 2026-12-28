import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createConnector, openJournal, openMarketplace, readConfig } from "../src/index.mjs";
import { defineConformance } from "./index.mjs";

const DEMO_PROVIDER = {
  openProvider: openMarketplace,
  category: {
    categoryId: "mugs",
    schemaVersion: "2026-01",
    values: [
      {
        fieldId: "material",
        type: "ENUM",
        values: ["ceramic"],
        unit: null,
        source: "SET",
      },
    ],
  },
};

const custom = process.env.CONFORMANCE_PROVIDER;
const { openProvider, category } = custom
  ? await import(pathToFileURL(resolve(custom)).href)
  : DEMO_PROVIDER;

defineConformance({
  createConnector,
  openJournal,
  readConfig,
  openProvider,
  category,
});
