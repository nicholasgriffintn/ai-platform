# ADR 0012: Share model definitions across provider offerings

Status: Implemented. Revised to read models.dev at runtime instead of storing a generated copy.

## Problem

We stored a generated copy of models.dev in the repository. Every upstream change needed a sync, a large diff and a deploy, and our corrections were mixed in with upstream facts. Corrections were written per model, so each new model missed them until someone noticed.

## Decision

Treat models.dev as the source for model facts and read it from the API. Keep only what upstream cannot tell us in the repository: global rules, provider rules, per-model overrides and our own models. Apply them in that order in one adapter, and keep the application on a single catalogue resolver.

Store the built catalogue in KV. Serve it from isolate memory and refresh it on a schedule, so no request depends on models.dev once a catalogue exists. Accept upstream endpoint addresses only where they match a known template, because they decide where provider credentials are sent.

## Consequences

New models, prices and retirements arrive without a commit. We also lose review before they go live: an upstream mistake reaches users until we override it, and a model that upstream drops disappears with it. Keeping the last good catalogue, and rejecting a list that shrinks by half, limits the damage from a bad response.

Catalogue lookups are asynchronous. Public IDs depend on stored ownership as well as provider order, so clearing the store can move an ID between providers. Model lifecycle beyond active or absent is not modelled: see [0011](0011-resolve-models-and-readiness-on-the-server.md) for the active-only policy this representation serves. Editing procedure lives in [catalogue operations](../../operations/model-catalogue.md).
