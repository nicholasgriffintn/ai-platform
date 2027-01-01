import { isDeepStrictEqual } from "node:util";

const HTTP_METHODS = ["get", "post", "put", "patch", "delete"];
const SCALAR_TYPES = new Set(["string", "number", "integer", "boolean"]);
const SCHEMA_PREFIX = "#/components/schemas/";
const OUTPUT_SUFFIX = "Output";
const PARAMETER_PREFIX = "#/components/parameters/";

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNullSchema(schema) {
  return isRecord(schema) && schema.type === "null";
}

function isNullable(schema) {
  return (
    isRecord(schema) &&
    ((Array.isArray(schema.type) && schema.type.includes("null")) ||
      (schema.anyOf?.some(isNullSchema) ?? false))
  );
}

function collectSchemaRefs(value, refs) {
  if (Array.isArray(value)) {
    value.forEach((item) => collectSchemaRefs(item, refs));
  } else if (isRecord(value)) {
    if (typeof value.$ref === "string" && value.$ref.startsWith(SCHEMA_PREFIX)) {
      refs.add(value.$ref.slice(SCHEMA_PREFIX.length));
    }

    Object.values(value).forEach((item) => collectSchemaRefs(item, refs));
  }
}

function reachableSchemas(document, roots) {
  const reached = new Set();

  roots.forEach((root) => collectSchemaRefs(root, reached));

  for (const name of reached) {
    collectSchemaRefs(document.components.schemas[name], reached);
  }

  return reached;
}

function selectPaths(document, operationIds) {
  const missing = new Set(operationIds);
  const paths = {};

  for (const [path, pathItem] of Object.entries(document.paths)) {
    for (const method of HTTP_METHODS) {
      const operation = pathItem[method];

      if (operation && missing.delete(operation.operationId)) {
        paths[path] = { ...paths[path], [method]: adaptOperation(document, operation) };
      }
    }
  }

  if (missing.size > 0) {
    throw new Error(`Unknown iOS operations: ${[...missing].join(", ")}`);
  }

  return paths;
}

function withoutNull(schema) {
  if (Array.isArray(schema.type)) {
    const types = schema.type.filter((type) => type !== "null");

    return { ...schema, type: types.length === 1 ? types[0] : types };
  }

  const anyOf = schema.anyOf.filter((item) => !isNullSchema(item));
  const { anyOf: _anyOf, ...rest } = schema;

  return anyOf.length === 1 ? { ...rest, ...anyOf[0] } : { ...rest, anyOf };
}

function resolveSchema(document, schema) {
  return schema.$ref
    ? document.components.schemas[schema.$ref.slice(SCHEMA_PREFIX.length)]
    : schema;
}

function unionMembers(document, schema) {
  const members = schema.oneOf ?? schema.anyOf;

  return members?.flatMap((member) => {
    const resolved = resolveSchema(document, member);

    return unionMembers(document, resolved) ?? [resolved];
  });
}

function mergeProperty(document, variants) {
  const plain = variants.map((variant) => (isNullable(variant) ? withoutNull(variant) : variant));
  const [first, ...rest] = plain;
  const nullable = variants.some(isNullable);

  if (rest.every((variant) => isDeepStrictEqual(variant, first))) {
    return nullable ? { anyOf: [first, { type: "null" }] } : first;
  }

  const types = new Set(plain.map((variant) => resolveSchema(document, variant).type));

  if (types.has("number")) {
    types.delete("integer");
  }

  const [type] = types;

  if (types.size !== 1 || !SCALAR_TYPES.has(type)) {
    return null;
  }

  return { type: nullable ? [type, "null"] : type };
}

function flattenTaggedUnion(document, schema) {
  const members = unionMembers(document, schema);

  if (!members || members.length < 2 || !members.every((member) => member.properties)) {
    return schema;
  }

  const names = [...new Set(members.flatMap((member) => Object.keys(member.properties)))];
  const isTagged = names.some((name) =>
    members.every((member) => member.properties[name]?.const !== undefined),
  );
  const properties = names.map((name) => [
    name,
    mergeProperty(
      document,
      members.flatMap((member) => member.properties[name] ?? []),
    ),
  ]);

  if (!isTagged || properties.some(([, property]) => property === null)) {
    return schema;
  }

  return {
    type: "object",
    properties: Object.fromEntries(properties),
    required: names.filter((name) => members.every((member) => member.required?.includes(name))),
  };
}

function flattenScalarUnion(document, schema) {
  const members = unionMembers(document, schema) ?? [schema];
  const isIntegerLiteral = members.every(
    (member) => member.type === "number" && Number.isInteger(member.const),
  );

  if (isIntegerLiteral) {
    return { type: "integer" };
  }

  const [{ type }] = members;
  const isScalarUnion =
    members.length > 1 && SCALAR_TYPES.has(type) && members.every((member) => member.type === type);

  return isScalarUnion ? { type } : schema;
}

function simplifySchema(document, schema, openEnums) {
  const present = flattenScalarUnion(document, isNullable(schema) ? withoutNull(schema) : schema);

  return openEnums ? flattenTaggedUnion(document, present) : present;
}

function adaptSchema(document, schema, openEnums) {
  if (Array.isArray(schema)) {
    return schema.map((item) => adaptSchema(document, item, openEnums));
  }

  if (!isRecord(schema)) {
    return schema;
  }

  const { properties, ...keywords } = simplifySchema(document, schema, openEnums);
  const adapted = Object.fromEntries(
    Object.entries(keywords).map(([key, value]) => [
      key,
      ["default", "example", "examples", "enum", "const", "required"].includes(key)
        ? value
        : adaptSchema(document, value, openEnums),
    ]),
  );

  if (Array.isArray(adapted.prefixItems)) {
    [adapted.items] = adapted.prefixItems;
    delete adapted.prefixItems;
  }

  if (adapted.additionalProperties === false) {
    delete adapted.additionalProperties;
  }

  delete adapted.propertyNames;
  delete adapted.contentEncoding;

  if (adapted.format === "date-time") {
    delete adapted.format;
  }

  if (openEnums && adapted.type === "string") {
    delete adapted.enum;
    delete adapted.const;
  }

  if (!properties) {
    return adapted;
  }

  return {
    ...adapted,
    required: keywords.required?.filter((name) => !isNullable(properties[name])),
    properties: Object.fromEntries(
      Object.entries(properties).map(([name, property]) => [
        name,
        adaptSchema(document, property, openEnums),
      ]),
    ),
  };
}

function adaptContent(document, container, openEnums) {
  if (!container?.content) {
    return container;
  }

  return {
    ...container,
    content: Object.fromEntries(
      Object.entries(container.content).map(([mediaType, media]) => [
        mediaType,
        { ...media, schema: adaptSchema(document, media.schema, openEnums) },
      ]),
    ),
  };
}

function resolveParameter(document, parameter) {
  return parameter.$ref
    ? document.components.parameters[parameter.$ref.slice(PARAMETER_PREFIX.length)]
    : parameter;
}

function successResponses(operation) {
  return Object.entries(operation.responses).filter(([status]) => !/^[45]/.test(status));
}

function adaptOperation(document, operation) {
  return {
    ...operation,
    parameters: operation.parameters
      ?.map((parameter) => resolveParameter(document, parameter))
      .map((parameter) => ({
        ...parameter,
        schema: adaptSchema(document, parameter.schema, false),
      })),
    requestBody: adaptContent(document, operation.requestBody, false),
    responses: Object.fromEntries(
      successResponses(operation).map(([status, response]) => [
        status,
        adaptContent(document, response, true),
      ]),
    ),
  };
}

function renameSchemaRefs(value, renames) {
  if (Array.isArray(value)) {
    return value.map((item) => renameSchemaRefs(item, renames));
  }

  if (!isRecord(value)) {
    return value;
  }

  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      key === "$ref" && renames.has(item) ? renames.get(item) : renameSchemaRefs(item, renames),
    ]),
  );
}

function preferOutputShapes(document) {
  const { schemas } = document.components;
  const outputs = Object.keys(schemas)
    .filter((name) => name.endsWith(OUTPUT_SUFFIX))
    .map((name) => [name, name.slice(0, -OUTPUT_SUFFIX.length)])
    .filter(([, name]) => name in schemas);
  const shapes = { ...schemas };

  for (const [output, name] of outputs) {
    shapes[name] = schemas[output];
    delete shapes[output];
  }

  return renameSchemaRefs(
    { ...document, components: { ...document.components, schemas: shapes } },
    new Map(
      outputs.map(([output, name]) => [`${SCHEMA_PREFIX}${output}`, `${SCHEMA_PREFIX}${name}`]),
    ),
  );
}

function selectOperations(document, operationIds) {
  return Object.values(document.paths)
    .flatMap((pathItem) => HTTP_METHODS.flatMap((method) => pathItem[method] ?? []))
    .filter((operation) => operationIds.includes(operation.operationId));
}

function assertSendable(document, operations) {
  const sent = reachableSchemas(
    document,
    operations.map((operation) => operation.requestBody),
  );
  const unsendable = [...sent].flatMap((name) => {
    const { properties = {}, required = [] } = document.components.schemas[name];

    return required
      .filter((property) => isNullable(properties[property]))
      .map((property) => `${name}.${property}`);
  });

  if (unsendable.length > 0) {
    throw new Error(
      `Swift clients omit null values, so give these request fields a default: ${unsendable.join(", ")}`,
    );
  }
}

export function toIosOpenApiDocument(source, operationIds) {
  const document = preferOutputShapes(source);

  assertSendable(source, selectOperations(source, operationIds));

  const paths = selectPaths(document, operationIds);
  const operations = Object.values(paths).flatMap((pathItem) => Object.values(pathItem));
  const used = reachableSchemas(document, operations);
  const received = reachableSchemas(
    document,
    operations.map((operation) => operation.responses),
  );

  return {
    openapi: document.openapi,
    info: { title: document.info.title, version: document.info.version },
    servers: document.servers,
    paths,
    components: {
      schemas: Object.fromEntries(
        Object.entries(document.components.schemas)
          .filter(([name]) => used.has(name))
          .map(([name, schema]) => [name, adaptSchema(document, schema, received.has(name))]),
      ),
    },
  };
}
