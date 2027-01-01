import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import {
  appleLoginSchema,
  authFlowResultSchema,
  githubCallbackSchema,
  githubLoginSchema,
  jwtTokenResponseSchema,
  nativeAuthExchangeSchema,
  userSchema,
  errorResponseSchema,
} from "@ngriffin_uk/polychat-schemas";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { type Context, Hono } from "hono";
import z from "zod/v4";

import { getServiceContext } from "~/infrastructure/context/serviceContext";
import { ResponseFactory } from "~/infrastructure/http/ResponseFactory";
import { addRoute } from "~/infrastructure/http/routeBuilder";
import { requireAuth } from "~/middleware/auth";
import { createRouteLogger } from "~/middleware/loggerMiddleware";
import { handleAppleIdentityTokenSignIn } from "~/modules/auth/application/apple";
import { handleAssistantAuthUiRequest } from "~/modules/auth/application/authUi";
import {
  buildNativeRedirectUri,
  requireNativeRedirectUri,
} from "~/modules/auth/application/native";
import {
  handleLogout,
  exchangeNativeAuthCode,
  generateNativeAuthExchangeCode,
  generateUserToken,
  extractSessionIdFromCookies,
  createLogoutCookie,
  createSessionCookie,
} from "~/modules/auth/application/sessions";
import { createAssistantGitHubAuth } from "~/modules/auth/application/sharedAuth";
import { getUserSettings } from "~/modules/auth/application/user";
import type { AnonymousUser, User } from "~/types";

import authAge from "./age";
import authApps from "./apps";
import authDevice from "./device";
import authMagicLink from "./magic-link";
import authWebauthn from "./webauthn";

const logger = getLogger({ prefix: "routes/auth" });

const app = new Hono();

const routeLogger = createRouteLogger("auth");

app.use("/*", (c, next) => {
  routeLogger.info(`Processing auth route: ${c.req.path}`);

  return next();
});

addRoute(app, "post", "/", {
  tags: ["auth"],
  summary: "Run a step of the sign-in flow",
  description: "Starts an OAuth redirect or sends a magic link, as the sign-in form asks.",
  responses: { 200: { description: "The next step", schema: authFlowResultSchema } },
  handler: async ({ raw, serviceContext }) => {
    const response = await handleAssistantAuthUiRequest({
      context: serviceContext,
      request: raw.req.raw,
      input: await raw.req.json(),
    });

    if (response.sessionToken) {
      raw.header("Set-Cookie", createSessionCookie(response.sessionToken));
    }

    return response.result;
  },
});

addRoute(app, "get", "/github", {
  tags: ["auth"],
  summary: "Initiates GitHub OAuth flow",
  querySchema: githubLoginSchema,
  responses: {
    302: { description: "Redirects to GitHub to authenticate the user" },
    400: {
      description: "Bad request or validation error",
      schema: errorResponseSchema,
    },
    500: {
      description: "Server error, such as missing configuration",
      schema: errorResponseSchema,
    },
  },
  handler: async ({ raw }) =>
    (async (c: Context) => {
      const { platform, redirect_uri, client_state } = c.req.valid("query" as never) as {
        platform?: "web" | "mobile" | "desktop";
        redirect_uri?: string;
        client_state?: string;
      };
      const nativePlatform = platform === "mobile" || platform === "desktop" ? platform : undefined;
      const nativeRedirectUri = nativePlatform
        ? requireNativeRedirectUri(redirect_uri, "/callback", nativePlatform)
        : undefined;

      if (nativePlatform === "desktop" && !client_state) {
        throw new AssistantError(
          "Desktop sign-in requires a client state",
          ErrorType.PARAMS_ERROR,
          400,
        );
      }

      const serviceContext = getServiceContext(c);
      const github = createAssistantGitHubAuth(serviceContext);
      const githubAuthUrl = await github.providers.github.startAuthorization({
        scopes: ["user:email"],
        ...(nativeRedirectUri && nativePlatform
          ? {
              context: {
                nativeRedirectUri,
                nativePlatform,
                ...(client_state ? { nativeClientState: client_state } : {}),
              },
            }
          : {}),
      });

      return c.redirect(githubAuthUrl.toString());
    })(raw),
});

addRoute(app, "get", "/github/callback", {
  tags: ["auth"],
  summary: "GitHub OAuth callback handler",
  querySchema: githubCallbackSchema,
  responses: {
    200: {
      description:
        "Given a GitHub OAuth code, this endpoint will authenticate the user and redirect to the original URL",
      schema: z.object({}),
    },
    400: {
      description: "Bad request or invalid code",
      schema: errorResponseSchema,
    },
    401: { description: "Authentication error", schema: errorResponseSchema },
  },
  handler: async ({ raw }) =>
    (async (c: Context) => {
      const { code, state } = c.req.valid("query" as never) as {
        code: string;
        state?: string;
      };

      const serviceContext = getServiceContext(c);
      const github = createAssistantGitHubAuth(serviceContext);
      const result = await github.providers.github.completeAuthorization({
        code,
        state: state ?? "",
      });

      if (result.status !== "authenticated") {
        throw new AssistantError("GitHub sign-in failed", ErrorType.AUTHENTICATION_ERROR);
      }

      const { user, token: sessionId } = result.session;

      if (user.continuation?.nativeRedirectUri) {
        const validatedRedirectUri = requireNativeRedirectUri(
          user.continuation.nativeRedirectUri,
          "/callback",
          user.continuation.nativePlatform ?? "mobile",
        );
        const { code: nativeCode } = await generateNativeAuthExchangeCode({
          context: serviceContext,
          userId: user.record.id,
          sessionId,
        });

        return c.redirect(
          buildNativeRedirectUri(validatedRedirectUri, {
            code: nativeCode,
            ...(user.continuation.nativeClientState
              ? { state: user.continuation.nativeClientState }
              : {}),
          }),
        );
      }

      c.header("Set-Cookie", createSessionCookie(sessionId));

      const redirectUri = `${c.env.APP_BASE_URL}/auth/callback`;

      return c.redirect(redirectUri);
    })(raw),
});

addRoute(app, "post", "/apple", {
  tags: ["auth"],
  summary: "Sign in with Apple",
  bodySchema: appleLoginSchema,
  responses: {
    200: {
      description: "Returns a JWT token for the authenticated Apple user",
      schema: jwtTokenResponseSchema,
    },
    400: {
      description: "Bad request or validation error",
      schema: errorResponseSchema,
    },
    401: {
      description: "Invalid Apple identity token",
      schema: errorResponseSchema,
    },
    500: {
      description: "JWT secret or Apple configuration missing",
      schema: errorResponseSchema,
    },
  },
  handler: async ({ raw }) =>
    (async (c: Context) => {
      const { identity_token, nonce, full_name } = c.req.valid("json" as never) as {
        identity_token: string;
        nonce: string;
        full_name?: string;
      };

      const serviceContext = getServiceContext(c);
      const { user, sessionId } = await handleAppleIdentityTokenSignIn({
        context: serviceContext,
        identityToken: identity_token,
        nonce,
        fullName: full_name,
      });

      c.header("Set-Cookie", createSessionCookie(sessionId));

      const { token, expires_in } = await generateUserToken({
        context: serviceContext,
        user,
        sessionId,
      });

      return ResponseFactory.success(c, {
        token,
        expires_in,
        token_type: "Bearer",
      });
    })(raw),
});

addRoute(app, "get", "/me", {
  tags: ["auth"],
  summary: "Get current user info",
  responses: {
    200: {
      description: "Returns the current user's information",
      schema: z.object({
        user: userSchema.nullable(),
        userSettings: z.record(z.string(), z.any()).optional(),
      }),
    },
    401: {
      description: "Invalid or expired session",
      schema: errorResponseSchema,
    },
  },
  handler: async ({ raw }) =>
    (async (c: Context) => {
      const user = c.get("user") as User | undefined;

      if (!user) {
        const anonymousUser = c.get("anonymousUser") as AnonymousUser | undefined;

        if (anonymousUser) {
          return ResponseFactory.success(c, {
            user: null,
            userSettings: null,
            anon: anonymousUser,
          });
        }

        return ResponseFactory.success(c, { user: null, userSettings: null });
      }

      try {
        const { repositories } = getServiceContext(c);
        const userSettings = await getUserSettings(repositories, user.id);

        return ResponseFactory.success(c, { user, userSettings });
      } catch (error) {
        logger.error(`Error fetching user settings for user ${user.id}:`, {
          error,
        });

        return ResponseFactory.success(c, { user, userSettings: null });
      }
    })(raw),
});

addRoute(app, "post", "/logout", {
  tags: ["auth"],
  summary: "Logout - clear session",
  responses: {
    200: {
      description: "Clears the session and logs the user out",
      schema: z.object({
        success: z.boolean(),
      }),
    },
    400: {
      description: "Bad request or validation error",
      schema: errorResponseSchema,
    },
  },
  handler: async ({ raw }) =>
    (async (c: Context) => {
      const cookies = c.req.header("Cookie") || "";
      const sessionId = extractSessionIdFromCookies(cookies);

      const serviceContext = getServiceContext(c);
      const user = c.get("user");

      await handleLogout({
        context: serviceContext,
        sessionId,
        userId: user?.id,
        notificationInstallationId: c.req.header("X-Notification-Installation") ?? null,
      });

      c.header("Set-Cookie", createLogoutCookie());

      return ResponseFactory.success(c, {
        success: true,
      });
    })(raw),
});

addRoute(app, "get", "/token", {
  tags: ["auth"],
  summary: "Generate a JWT token for the authenticated user",
  responses: {
    200: {
      description: "Returns a JWT token for the authenticated user",
      schema: jwtTokenResponseSchema,
    },
    401: {
      description: "Authentication required",
      schema: errorResponseSchema,
    },
    500: {
      description: "JWT secret not configured",
      schema: errorResponseSchema,
    },
  },
  middleware: [requireAuth],
  handler: async ({ raw }) =>
    (async (c: Context) => {
      const user = c.get("user");

      if (!user) {
        throw new AssistantError("Authentication required", ErrorType.AUTHENTICATION_ERROR);
      }

      const cookies = c.req.header("Cookie") || "";
      const sessionId = extractSessionIdFromCookies(cookies);

      const serviceContext = getServiceContext(c);
      const { token, expires_in } = await generateUserToken({
        context: serviceContext,
        user,
        sessionId,
      });

      return ResponseFactory.success(c, {
        token,
        expires_in: expires_in,
        token_type: "Bearer",
      });
    })(raw),
});

addRoute(app, "post", "/native/exchange", {
  tags: ["auth"],
  summary: "Exchange a native sign-in code for a user token",
  bodySchema: nativeAuthExchangeSchema,
  responses: {
    200: {
      description: "Returns a JWT token for the authenticated native user",
      schema: jwtTokenResponseSchema,
    },
    401: {
      description: "Invalid or expired sign-in code",
      schema: errorResponseSchema,
    },
    500: {
      description: "JWT secret not configured",
      schema: errorResponseSchema,
    },
  },
  handler: async ({ raw }) =>
    (async (c: Context) => {
      const { code } = c.req.valid("json" as never) as { code: string };
      const serviceContext = getServiceContext(c);
      const { token, expires_in, sessionId } = await exchangeNativeAuthCode({
        context: serviceContext,
        code,
      });

      c.header("Set-Cookie", createSessionCookie(sessionId));

      return ResponseFactory.success(c, {
        token,
        expires_in,
        token_type: "Bearer",
      });
    })(raw),
});

app.route("/age", authAge);

app.route("/webauthn", authWebauthn);

app.route("/magic-link", authMagicLink);

app.route("/device", authDevice);

app.route("/apps", authApps);

export default app;
