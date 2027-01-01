import type { OpenApiDocument } from "./document";

type PathItem = NonNullable<NonNullable<OpenApiDocument["paths"]>[string]>;
type Operation = NonNullable<PathItem["get"]>;

const OPERATION_METHODS = ["get", "post", "put", "patch", "delete"] as const;

function describesOutcome(operation: Operation): boolean {
  const responses = Object.entries(operation.responses ?? {});

  if (responses.some(([status]) => status === "405")) {
    return true;
  }

  const outcomes = responses.filter(([status]) => Number(status) < 400);

  return (
    outcomes.length > 0 &&
    outcomes.every(
      ([status, response]) =>
        (status !== "200" && status !== "201") || ("content" in response && response.content),
    )
  );
}

export function assertCompleteDocument(document: Pick<OpenApiDocument, "paths">): void {
  const incomplete = Object.entries(document.paths ?? {}).flatMap(([path, item]) =>
    OPERATION_METHODS.filter((method) => {
      const operation = item?.[method];

      return operation && !describesOutcome(operation);
    }).map((method) => `${method.toUpperCase()} ${path}`),
  );

  if (incomplete.length > 0) {
    throw new Error(
      `These operations declare no success response with content:\n${incomplete.join("\n")}`,
    );
  }
}
