import {isIPv4} from "node:net";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { createDefaultCharacterForNewInstallation } from "./app/default-character.js";
import { EPHEMERAL_STATE_DIRECTORY_NAME } from "./app/state-directory.js";
import { CompanionKernel, CompanionStore } from "./domain/index.js";
import {
  createImGatewayFromEnvironment,
  LocalImGateway,
  type LocalImCore,
  UnavailableImGateway,
} from "./im/index.js";
import { createHttpServer, disposeHttpServerOwnedResources, remoteMailboxFor } from "./http/router.js";
import { createBundledTypeScriptLspRuntimeConfiguration } from "./lsp/index.js";

import {createAdminHttp} from "./carbon/admin-http.js";
import {savedListener,lanSettings,adminPasswordFile} from "./carbon/lan-settings.js";
import {loadLanConfig,httpTestConfig} from "./carbon/lan-config.js";
import {createLanServer} from "./carbon/lan.js";
const httpHost=process.env.CARBON_LAN_HTTP;
if(httpHost!==undefined){
  if(process.env.CARBON_LAN_CONFIG!==undefined)throw Error("Choose either LAN HTTPS or temporary HTTP, never both");
  if(!process.stdout.isTTY)throw Error("Temporary LAN HTTP needs an interactive terminal for the disposable password");
  console.warn("警告：HTTP 不加密口令和信件，仅用于隔离网络和测试数据。");
}
const explicitLan=httpHost!==undefined?httpTestConfig(httpHost):process.env.CARBON_LAN_CONFIG===undefined?undefined:loadLanConfig(process.env.CARBON_LAN_CONFIG);
const port = Number(process.env.CARBON_PORT ?? process.env.PORT ?? 8765);
const host = process.env.CARBON_HOST ?? process.env.HOST ?? "127.0.0.1";
const testMode = process.env.RP_AGENT_TEST_MODE === "1";
const forceShutdownAfterMs = 10_000;
const hardExitAfterMs = 1_000;

if (!isLoopbackHost(host)) {
  throw new Error(
    "Carbon Chain administration may only bind to a loopback host; use npm run start:lan for the separate authenticated HTTPS mailbox",
  );
}

const imRuntimeMode = resolveImRuntimeMode(process.env, testMode);
const store = new CompanionStore();
const databasePath = store.stateDir ? join(store.stateDir, "rp-agent.sqlite") : undefined;
const isNewInstallation = Boolean(databasePath && !existsSync(databasePath));
const workspaceDir = resolve(
  store.stateDir
    ? join(store.stateDir, "workspace")
    : join(process.cwd(), EPHEMERAL_STATE_DIRECTORY_NAME, "workspace"),
);
if (store.stateDirectoryMigrationNeeded) {
  console.warn(
    `Using legacy state directory ${store.stateDir}; stop Carbon Chain and run npm run migrate:state before removing .rp-agent compatibility`,
  );
}
const localImGateway = imRuntimeMode === "local"
  ? new LocalImGateway(requiredStateDirectory(store.stateDir), workspaceDir)
  : undefined;
const imGateway = localImGateway ?? (imRuntimeMode === "external"
  ? createImGatewayFromEnvironment({
      ...process.env,
      YOURCHAR_IM_GATEWAY_URL: process.env.CARBON_IM_GATEWAY_URL ??
        process.env.YOURCHAR_IM_GATEWAY_URL ??
        process.env.RP_AGENT_IM_GATEWAY_URL,
      YOURCHAR_IM_GATEWAY_TOKEN: process.env.CARBON_IM_GATEWAY_TOKEN ??
        process.env.YOURCHAR_IM_GATEWAY_TOKEN ??
        process.env.RP_AGENT_IM_GATEWAY_TOKEN,
    })
  : new UnavailableImGateway("IM Channel Runtime 默认关闭；可用 CARBON_IM_RUNTIME_MODE 显式启用"));
const lspRuntimeConfiguration = createBundledTypeScriptLspRuntimeConfiguration();
const kernel = new CompanionKernel({
  store,
  workspaceDir,
  imGateway,
  agentCapabilityPackages: lspRuntimeConfiguration.packages,
  agentRuntimeProfiles: lspRuntimeConfiguration.profiles,
});
const defaultCharacter = createDefaultCharacterForNewInstallation(kernel, isNewInstallation);
if (defaultCharacter) {
  console.log(`Created Carbon Chain starter pen pal: ${defaultCharacter.name}.`);
}

if (localImGateway) {
  const localCore: LocalImCore = {
    isWechatTypingEnabled: () => kernel.isWechatTypingEnabled(),
    receiveInboundEvent: (event) => kernel.receiveImInboundEvent(event),
    claimPendingOutbox: (input) => kernel.claimImPendingOutbox(input),
    acknowledgeOutbox: (input) => kernel.acknowledgeImOutbox(input),
    authorizeOutbox: (id, leaseToken) => kernel.authorizeImOutbox(id, leaseToken),
  };
  try {
    await localImGateway.attachCore(localCore);
  } catch (error) {
    try {
      await localImGateway.dispose();
    } finally {
      kernel.dispose();
    }
    throw error;
  }
  console.log("Bundled IM Channel Runtime started (Feishu + WeChat).");
} else if (imRuntimeMode === "external") {
  console.log("External IM Channel Runtime selected: configured");
}

const server = createHttpServer({
  kernel,
  testMode,
  // Off means no external ingress, even if an old token remains in the environment.
  imGatewaySecret: imRuntimeMode === "off" ? "" :
    process.env.CARBON_IM_GATEWAY_INGRESS_TOKEN ?? process.env.CARBON_IM_GATEWAY_TOKEN,
});
function configuredLan(){
  if(explicitLan||!store.stateDir||testMode)return explicitLan;
  try{return savedListener(store.stateDir)}
  catch(error){console.error('LAN disabled. Check local network settings.',error);return undefined}
}
const lanConfig=configuredLan();
const lanServer=lanConfig?createLanServer(lanConfig,remoteMailboxFor(server)):undefined;
if(lanServer&&lanConfig){
  try{
  await new Promise<void>((done,fail)=>{
    lanServer.once("error",fail);
    lanServer.listen(lanConfig.port,lanConfig.host,()=>{lanServer.removeListener("error",fail);done()});
  });
  if("httpTest" in lanConfig){
    if(explicitLan)console.log(`临时信箱 http://${lanConfig.host}:${lanConfig.port}/  用户 carbon  本次密码 ${lanConfig.token} （来稿需本机批准）`);
    else console.log(`HTTP 信箱 http://${lanConfig.host}:${lanConfig.port}/ 用户 carbon`);
  }else console.log("Carbon Chain LAN mailbox: https://"+lanConfig.host+":"+lanConfig.port+"/ (local approval required to send)");
  }catch(error){if(explicitLan)throw error;console.error("LAN disabled. Check address and port.",error)}
}
async function startAdmin(){
  const root=store.stateDir;
  if(!root||testMode)return;
  const ip=process.env.CARBON_ADMIN_HTTP??lanSettings(root).adminHost;
  if(!ip)return;
  if(ip===lanConfig?.host&&port===lanConfig.port)throw Error('Admin and mailbox ports must differ');
  const {listener,password}=createAdminHttp(ip,server);
  const file=adminPasswordFile(root,password);
  await new Promise<void>((ok,fail)=>{
    listener.once('error',fail);
    listener.listen(port,ip,()=>{listener.removeListener('error',fail);ok()});
  });
  const address=listener.address();
  console.warn('HTTP 管理后台未加密，仅限可信测试网络。');
  console.log('Carbon Chain Admin http://'+ip+':'+(typeof address==='object'&&address?address.port:port)+'/  用户 carbon  本次密码文件 '+file);
  return listener;
}
const adminServer=await startAdmin().catch(error=>{console.error('HTTP admin disabled:',error);return undefined});
server.listen(port, host, () => {
  const address = server.address();
  const listeningPort = address && typeof address === "object" ? address.port : port;
  console.log(`Carbon Chain listening on http://${host.includes(":")?"["+host+"]":host}:${listeningPort}`);
});

let shutdownStarted = false;
let resourceDisposalOperation: Promise<void> | undefined;

function disposeResources(): Promise<void> {
  if (resourceDisposalOperation) return resourceDisposalOperation;
  resourceDisposalOperation = (async () => {
    const errors: Error[] = [];
    if (localImGateway) {
      try {
        await localImGateway.dispose();
      } catch (error) {
        errors.push(error instanceof Error ? error : new Error(String(error)));
      }
    }
    try {
      kernel.dispose();
    } catch (error) {
      errors.push(error instanceof Error ? error : new Error(String(error)));
    }
    if (errors.length === 1) throw errors[0];
    if (errors.length > 1) throw new AggregateError(errors, "failed to dispose Carbon Chain resources");
  })();
  return resourceDisposalOperation;
}

function shutdown(signal: "SIGTERM" | "SIGINT"): void {
  if (shutdownStarted) return;
  shutdownStarted = true;
  // Stop all remote work before freeing the shared mailbox/kernel.
  adminServer?.close();adminServer?.closeAllConnections();
  lanServer?.close();lanServer?.closeAllConnections();
  console.log(`Carbon Chain received ${signal}; shutting down.`);

  let hardExitTimer: NodeJS.Timeout | undefined;
  const forceTimer = setTimeout(() => {
    console.error("Carbon Chain graceful shutdown timed out; closing active HTTP connections.");
    server.closeAllConnections();
    hardExitTimer = setTimeout(() => {
      console.error("Carbon Chain forced shutdown did not complete.");
      disposeHttpServerOwnedResources(server);
      void disposeResources().finally(() => process.exit(1));
    }, hardExitAfterMs);
  }, forceShutdownAfterMs);

  server.close(async (error) => {
    const notRunning = (error as NodeJS.ErrnoException | undefined)?.code === "ERR_SERVER_NOT_RUNNING";
    if (error && !notRunning) {
      console.error("Carbon Chain shutdown failed while releasing service resources.");
      process.exitCode = 1;
    }
    try {
      await disposeResources();
    } catch (disposeError) {
      console.error("Carbon Chain shutdown failed while disposing runtime resources.", disposeError);
      process.exitCode = 1;
    } finally {
      clearTimeout(forceTimer);
      if (hardExitTimer) clearTimeout(hardExitTimer);
    }
    if (!process.exitCode) {
      console.log("Carbon Chain stopped.");
      process.exitCode = 0;
    }
  });
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

function isLoopbackHost(value: string): boolean {
  return value === "::1" || (isIPv4(value) && value.startsWith("127."));
}

type ImRuntimeMode = "local" | "external" | "off";

function resolveImRuntimeMode(
  environment: NodeJS.ProcessEnv,
  isTestMode: boolean,
): ImRuntimeMode {
  const configured = (
    environment.CARBON_IM_RUNTIME_MODE ??
    environment.YOURCHAR_IM_RUNTIME_MODE ??
    environment.RP_AGENT_IM_RUNTIME_MODE ??
    "off"
  ).trim().toLowerCase();
  if (
    configured !== "auto" && configured !== "local" &&
    configured !== "external" && configured !== "off"
  ) {
    throw new Error("CARBON_IM_RUNTIME_MODE must be auto, local, external, or off");
  }
  if (configured === "local" || configured === "external" || configured === "off") {
    return configured;
  }
  if (
    environment.CARBON_IM_GATEWAY_URL?.trim() ||
    environment.YOURCHAR_IM_GATEWAY_URL?.trim() ||
    environment.RP_AGENT_IM_GATEWAY_URL?.trim()
  ) {
    return "external";
  }
  return isTestMode ? "off" : "local";
}

function requiredStateDirectory(value: string | undefined): string {
  if (!value) {
    throw new Error("Bundled IM Channel Runtime requires a persistent YourChar state directory");
  }
  return value;
}
