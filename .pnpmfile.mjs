export const hooks = {
  readPackage(manifest) {
    if (manifest.name !== "openapi-typescript") {
      return manifest;
    }

    const { typescript: _peer, ...peerDependencies } = manifest.peerDependencies;

    return {
      ...manifest,
      dependencies: { ...manifest.dependencies, typescript: "5.9.3" },
      peerDependencies,
    };
  },
};
