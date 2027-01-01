import fs from "node:fs/promises";

import openapiTS, { astToString, stringToAST } from "openapi-typescript";

const [document, output] = process.argv.slice(2);
const componentPath = /^#\/components\/schemas\/([^/]+)$/;
const openEndedComponents = new Set(["RecipeConnectorProvider"]);

function expandExhaustiveRecords(node) {
  if (Array.isArray(node)) {
    return node.map(expandExhaustiveRecords);
  }

  if (typeof node !== "object" || node === null) {
    return node;
  }

  const expanded = Object.fromEntries(
    Object.entries(node).map(([key, value]) => [key, expandExhaustiveRecords(value)]),
  );

  if (!expanded.propertyNames || !expanded.required || expanded.properties) {
    return expanded;
  }

  return {
    type: "object",
    required: expanded.required,
    properties: Object.fromEntries(
      expanded.required.map((key) => [key, expanded.additionalProperties]),
    ),
  };
}

function isRecursiveUnion(schema, name) {
  return Boolean(schema.anyOf && JSON.stringify(schema).includes(`"#/components/schemas/${name}"`));
}

function importSharedType(schema, path) {
  const name = componentPath.exec(path ?? "")?.[1];

  if (!name || !(openEndedComponents.has(name) || isRecursiveUnion(schema, name))) {
    return undefined;
  }

  const [alias] = stringToAST(`type ${name} = import("@ngriffin_uk/polychat-schemas").${name};`);

  return alias.type;
}

function omitErrorResponses(source) {
  for (const pathItem of Object.values(source.paths)) {
    for (const operation of Object.values(pathItem)) {
      operation.responses = Object.fromEntries(
        Object.entries(operation.responses).filter(([status]) => Number(status) < 400),
      );
    }
  }

  return source;
}

const source = expandExhaustiveRecords(
  omitErrorResponses(JSON.parse(await fs.readFile(document, "utf8"))),
);
const ast = await openapiTS(source, {
  defaultNonNullable: false,
  transform: (schema, { path }) => importSharedType(schema, path),
});

await fs.writeFile(output, astToString(ast));
