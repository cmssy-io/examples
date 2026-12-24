import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { buildClientSchema, buildSchema, getIntrospectionQuery, parse, validate, type GraphQLSchema } from "graphql";

// Checks every GraphQL text in this package against the schema: of a running
// cmssy, or of files when CMSSY_SCHEMA and CMSSY_DELIVERY_SCHEMA name them.
const load = async (file: string | undefined, url: string | undefined): Promise<GraphQLSchema> => {
  if (file) return buildSchema(readFileSync(file, "utf8"));
  if (!url) throw new Error("Set CMSSY_API_URL and CMSSY_STORE_URL, or CMSSY_SCHEMA and CMSSY_DELIVERY_SCHEMA");
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ query: getIntrospectionQuery() }),
  });
  const { data } = (await response.json()) as { data?: Parameters<typeof buildClientSchema>[0] };
  if (!data) throw new Error(`${url} does not serve its schema. Use a schema file`);
  return buildClientSchema(data);
};
const { CMSSY_SCHEMA, CMSSY_DELIVERY_SCHEMA, CMSSY_API_URL, CMSSY_STORE_URL } = process.env;
const admin = await load(CMSSY_SCHEMA, CMSSY_API_URL);
const store = await load(CMSSY_DELIVERY_SCHEMA, CMSSY_STORE_URL);

const sources = [
  "README.md",
  ...["src", "test/acceptance"].flatMap((dir) => readdirSync(dir).filter((f) => f.endsWith(".ts")).map((f) => join(dir, f))),
];
const PATTERNS = [
  /```graphql\n(?<query>[\s\S]*?)```/g,
  /GraphQL \*\/ `(?<query>[\s\S]*?)`/g,
  /(?<quote>["'`])(?<query>(?:query|mutation)\s*[({][\s\S]*?)\k<quote>/g,
];

let count = 0;
const problems: string[] = [];
for (const file of sources) {
  const text = readFileSync(file, "utf8").replaceAll("${PAYMENT}", "id kind status applied");
  for (const pattern of PATTERNS)
    for (const { groups } of text.matchAll(pattern)) {
      const query = groups!.query!;
      count += 1;
      const document = parse(query);
      const wrong = validate(admin, document);
      if (wrong.length && validate(store, document).length)
        problems.push(`${file}: ${wrong.map((e) => e.message).join("; ")}\n    ${query.trim().slice(0, 120)}`);
    }
}
if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(`${count} operations match the schema`);
