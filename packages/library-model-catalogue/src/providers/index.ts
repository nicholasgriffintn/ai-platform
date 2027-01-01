import { z } from "zod/v4";

import { providerDefinitionSchema, type ProviderDefinitions } from "../schema.js";
import alibaba from "./alibaba.json" with { type: "json" };
import anthropic from "./anthropic.json" with { type: "json" };
import azureOpenai from "./azure-openai.json" with { type: "json" };
import baseten from "./baseten.json" with { type: "json" };
import bedrockMantle from "./bedrock-mantle.json" with { type: "json" };
import bedrock from "./bedrock.json" with { type: "json" };
import boundless from "./boundless.json" with { type: "json" };
import cartesia from "./cartesia.json" with { type: "json" };
import cerebras from "./cerebras.json" with { type: "json" };
import chutes from "./chutes.json" with { type: "json" };
import cloudflareAiGateway from "./cloudflare-ai-gateway.json" with { type: "json" };
import cohere from "./cohere.json" with { type: "json" };
import cortecs from "./cortecs.json" with { type: "json" };
import crusoe from "./crusoe.json" with { type: "json" };
import databricks from "./databricks.json" with { type: "json" };
import deepinfra from "./deepinfra.json" with { type: "json" };
import deepseek from "./deepseek.json" with { type: "json" };
import digitalocean from "./digitalocean.json" with { type: "json" };
import edenAi from "./edenai.json" with { type: "json" };
import elevenlabs from "./elevenlabs.json" with { type: "json" };
import exa from "./exa.json" with { type: "json" };
import fal from "./fal.json" with { type: "json" };
import fireworks from "./fireworks.json" with { type: "json" };
import githubCopilot from "./github-copilot.json" with { type: "json" };
import gitlab from "./gitlab.json" with { type: "json" };
import googleAiStudio from "./google-ai-studio.json" with { type: "json" };
import googleVertex from "./google-vertex.json" with { type: "json" };
import greenpt from "./greenpt.json" with { type: "json" };
import grok from "./grok.json" with { type: "json" };
import groq from "./groq.json" with { type: "json" };
import helicone from "./helicone.json" with { type: "json" };
import hetzner from "./hetzner.json" with { type: "json" };
import huggingface from "./huggingface.json" with { type: "json" };
import hyperbolic from "./hyperbolic.json" with { type: "json" };
import ideogram from "./ideogram.json" with { type: "json" };
import inception from "./inception.json" with { type: "json" };
import inference from "./inference.json" with { type: "json" };
import ioNet from "./io-net.json" with { type: "json" };
import kilo from "./kilo.json" with { type: "json" };
import kimiForCoding from "./kimi-for-coding.json" with { type: "json" };
import lucidquery from "./lucidquery.json" with { type: "json" };
import meta from "./meta.json" with { type: "json" };
import minimax from "./minimax.json" with { type: "json" };
import mistral from "./mistral.json" with { type: "json" };
import modal from "./modal.json" with { type: "json" };
import moonshot from "./moonshot.json" with { type: "json" };
import morph from "./morph.json" with { type: "json" };
import nearAi from "./nearai.json" with { type: "json" };
import nebius from "./nebius.json" with { type: "json" };
import nova from "./nova.json" with { type: "json" };
import novitaAi from "./novita-ai.json" with { type: "json" };
import nvidia from "./nvidia.json" with { type: "json" };
import oci from "./oci.json" with { type: "json" };
import ollamaCloud from "./ollama-cloud.json" with { type: "json" };
import openai from "./openai.json" with { type: "json" };
import opencodeGo from "./opencode-go.json" with { type: "json" };
import opencode from "./opencode.json" with { type: "json" };
import openrouter from "./openrouter.json" with { type: "json" };
import ovhcloud from "./ovhcloud.json" with { type: "json" };
import parallel from "./parallel.json" with { type: "json" };
import perplexityAgent from "./perplexity-agent.json" with { type: "json" };
import perplexityAi from "./perplexity-ai.json" with { type: "json" };
import phala from "./phala.json" with { type: "json" };
import poe from "./poe.json" with { type: "json" };
import polly from "./polly.json" with { type: "json" };
import poolside from "./poolside.json" with { type: "json" };
import regoloAi from "./regolo-ai.json" with { type: "json" };
import replicate from "./replicate.json" with { type: "json" };
import requesty from "./requesty.json" with { type: "json" };
import sakana from "./sakana.json" with { type: "json" };
import sambanova from "./sambanova.json" with { type: "json" };
import sapAiCore from "./sap-ai-core.json" with { type: "json" };
import scaleway from "./scaleway.json" with { type: "json" };
import siliconflow from "./siliconflow.json" with { type: "json" };
import snowflakeCortex from "./snowflake-cortex.json" with { type: "json" };
import standardcompute from "./standardcompute.json" with { type: "json" };
import theGridAi from "./the-grid-ai.json" with { type: "json" };
import thinkingmachines from "./thinkingmachines.json" with { type: "json" };
import tinfoil from "./tinfoil.json" with { type: "json" };
import togetherAi from "./together-ai.json" with { type: "json" };
import typesafe from "./typesafe.json" with { type: "json" };
import upstage from "./upstage.json" with { type: "json" };
import venice from "./venice.json" with { type: "json" };
import vercel from "./vercel.json" with { type: "json" };
import vultr from "./vultr.json" with { type: "json" };
import watsonx from "./watsonx.json" with { type: "json" };
import workersAi from "./workers-ai.json" with { type: "json" };
import zai from "./zai.json" with { type: "json" };

export const providerDefinitions: ProviderDefinitions = z
  .record(z.string(), providerDefinitionSchema)
  .parse({
    openai,
    anthropic,
    mistral,
    morph,
    bedrock,
    "bedrock-mantle": bedrockMantle,
    deepinfra,
    deepseek,
    "azure-openai": azureOpenai,
    grok,
    groq,
    huggingface,
    openrouter,
    parallel,
    "perplexity-ai": perplexityAi,
    requesty,
    "workers-ai": workersAi,
    "together-ai": togetherAi,
    "google-ai-studio": googleAiStudio,
    elevenlabs,
    cartesia,
    fireworks,
    hyperbolic,
    inference,
    chutes,
    vercel,
    upstage,
    "github-copilot": githubCopilot,
    inception,
    replicate,
    exa,
    fal,
    ideogram,
    cerebras,
    cohere,
    opencode,
    "opencode-go": opencodeGo,
    cortecs,
    nova,
    poolside,
    hetzner,
    alibaba,
    zai,
    moonshot,
    minimax,
    "google-vertex": googleVertex,
    "ollama-cloud": ollamaCloud,
    meta,
    greenpt,
    lucidquery,
    ovhcloud,
    "regolo-ai": regoloAi,
    sakana,
    standardcompute,
    "the-grid-ai": theGridAi,
    "kimi-for-coding": kimiForCoding,
    thinkingmachines,
    typesafe,
    kilo,
    nebius,
    baseten,
    nvidia,
    polly,
    "perplexity-agent": perplexityAgent,
    sambanova,
    siliconflow,
    "novita-ai": novitaAi,
    digitalocean,
    crusoe,
    scaleway,
    modal,
    venice,
    phala,
    oci,
    vultr,
    tinfoil,
    nearai: nearAi,
    poe,
    edenai: edenAi,
    helicone,
    "io-net": ioNet,
    boundless,
    databricks,
    "snowflake-cortex": snowflakeCortex,
    gitlab,
    watsonx,
    "sap-ai-core": sapAiCore,
    "cloudflare-ai-gateway": cloudflareAiGateway,
  });
