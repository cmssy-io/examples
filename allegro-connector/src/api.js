import { setTimeout as delay } from "node:timers/promises";
import { required } from "./sale.js";

const oauth = "https://allegro.pl.allegrosandbox.pl/auth/oauth/";
const sandbox = "https://api.allegro.pl.allegrosandbox.pl";
const media = "application/vnd.allegro.public.v1+json";
const hosted = "https://api.cmssy.io/graphql";

async function request(url, options, redirect = "error") {
  const res = await fetch(url, {
    ...options,
    redirect,
    signal: AbortSignal.timeout(25000),
  });
  const data = await res.json().catch(() => null);
  return { res, data };
}

export function seller(env, store) {
  const id = required(env.ALLEGRO_CLIENT_ID, "Set ALLEGRO_CLIENT_ID");
  const secret = required(
    env.ALLEGRO_CLIENT_SECRET,
    "Set ALLEGRO_CLIENT_SECRET",
  );
  const authorization =
    "Basic " + Buffer.from(id + ":" + secret).toString("base64");
  const key = "auth-" + encodeURIComponent(id);
  async function grant(path, args) {
    const { res, data } = await request(oauth + path, {
      method: "POST",
      headers: {
        authorization,
        "content-type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams(args),
    });
    if (
      !res.ok &&
      !["authorization_pending", "slow_down"].includes(data?.error)
    )
      throw Error("OAuth " + res.status + " " + (data?.error ?? "failed"));
    return required(data, "No OAuth response");
  }
  function save(data) {
    required(
      data.access_token && data.refresh_token && data.expires_in,
      "Invalid OAuth response",
    );
    const auth = {
      access: data.access_token,
      refresh: data.refresh_token,
      until: Date.now() + 1000 * data.expires_in,
    };
    store.set(key, auth);
    return auth;
  }
  async function login() {
    const code = await grant("device?client_id=" + encodeURIComponent(id), {});
    required(
      code.device_code && code.verification_uri_complete && code.expires_in,
      "Invalid device response",
    );
    required(
      new URL(code.verification_uri_complete).origin === new URL(oauth).origin,
      "Invalid verification host",
    );
    console.log("Autoryzuj konto testowe:", code.verification_uri_complete);
    const expires = Date.now() + 1000 * code.expires_in;
    let seconds = Math.max(1, Number(code.interval || 5));
    while (Date.now() < expires) {
      await delay(seconds * 1000);
      const data = await grant("token", {
        grant_type: "urn:ietf:params:oauth:grant-type:device_code",
        device_code: code.device_code,
      });
      if (data.error === "slow_down") seconds += 5;
      if (!data.error) {
        save(data);
        return;
      }
    }
    throw Error("Device login expired");
  }
  async function token(force) {
    const a = required(store.get(key), "Run login");
    if (a.until >= Date.now() + 60000 && !force) return a;
    return save(
      await grant("token", {
        grant_type: "refresh_token",
        refresh_token: a.refresh,
      }),
    );
  }
  let verified = null;
  /**
   * One sandbox call, with the raw outcome left to the caller.
   * request(method: "GET" | "POST" | "PATCH", path: string, body?: object)
   *   => Promise<{ status: number, data: object | null,
   *                location: string | null, retryAfter: number | null }>
   * `location` is a same-origin path, `retryAfter` is whole seconds.
   * Redirects are never followed. Only a GET is repeated, once, after a 401.
   * A write goes out only with the token that GET /me last answered for. After
   * a refresh or a new login GET /me is asked again and must name the same
   * seller, else the write is not sent and the error has code SELLER_UNVERIFIED.
   * Any other thrown error leaves the outcome of a write unknown.
   */
  async function sandboxRequest(
    method,
    path,
    body,
    { sellerId, deadlineMs } = {},
  ) {
    const write = method === "POST" || method === "PATCH";
    required(
      write
        ? body && typeof body === "object"
        : method === "GET" && body === undefined,
      "Unsupported sandbox request",
    );
    const expected = sellerId ?? (write ? verified?.id : null);
    let auth = await token(false);
    const send = (target, payload) => {
      required(
        typeof path === "string" &&
          /^\/[\w./~?=&%-]*$/.test(path) &&
          !path.startsWith("//") &&
          !/token|secret|authorization/i.test(path) &&
          ![secret, auth.access, auth.refresh].some((v) => path.includes(v)),
        "Unsafe sandbox path",
      );
      return request(
        sandbox + target,
        {
          method: payload ? method : "GET",
          headers: {
            authorization: "Bearer " + auth.access,
            accept: media,
            ...(payload && { "content-type": media }),
          },
          ...(payload && { body: JSON.stringify(payload) }),
        },
        "manual",
      );
    };
    const checkSeller = async () => {
      if (path === "/me" && !write) return;
      if (!write && !sellerId) return;
      if (
        expected &&
        verified?.access === auth.access &&
        verified.id === expected
      )
        return;
      const me = expected && (await send("/me"));
      if (!expected || me?.res.status !== 200 || me.data?.id !== expected)
        throw Object.assign(Error("The token is not verified for the seller"), {
          code: "SELLER_UNVERIFIED",
        });
      verified = { access: auth.access, id: expected };
    };
    await checkSeller();
    if (write && deadlineMs !== undefined && !(Date.now() < deadlineMs))
      throw Object.assign(
        Error("The command deadline passed before dispatch"),
        { code: "DEADLINE_EXCEEDED" },
      );
    let { res, data } = await send(path, body);
    if (res.status === 401 && !write) {
      auth = await token(true);
      await checkSeller();
      ({ res, data } = await send(path));
    }
    if (path === "/me")
      verified =
        res.status === 200 && typeof data?.id === "string"
          ? { access: auth.access, id: data.id }
          : null;
    const target = res.headers.get("location");
    const next =
      target && URL.canParse(target, sandbox) ? new URL(target, sandbox) : null;
    const seconds = res.headers.get("retry-after") ?? "";
    return {
      status: res.status,
      data,
      location:
        next?.origin === sandbox && !next.username && !next.password
          ? next.pathname + next.search
          : null,
      retryAfter: /^\d{1,6}$/.test(seconds) ? Number(seconds) : null,
    };
  }
  async function api(path, body, retry = true) {
    const a = await token(!retry);
    const command =
      path.startsWith("/sale/offer-quantity-change-commands/") ||
      path.startsWith("/sale/offer-publication-commands/");
    const { res, data } = await request(sandbox + path, {
      method: !body ? "GET" : command ? "PUT" : "PATCH",
      headers: {
        authorization: "Bearer " + a.access,
        accept: path.startsWith("/order/customer-returns?")
          ? "application/vnd.allegro.beta.v1+json"
          : media,
        "content-type": media,
      },
      body: JSON.stringify(body),
    });
    if (res.status === 401 && retry) return api(path, body, false);
    if (command && body && res.status === 409) return api(path);
    if (command && !body && res.status === 404) return null;
    if (res.status === 404 && !body && path.startsWith("/sale/product-offers/"))
      throw Object.assign(Error("Offer not found"), {
        code: "OFFER_NOT_FOUND",
      });
    if (!res.ok)
      throw Error(
        "Allegro " + res.status + " " + (data?.errors?.[0]?.code ?? "failed"),
      );
    if (res.status === 202) return { pending: true };
    return required(data, "No Allegro response");
  }
  return { login, api, request: sandboxRequest };
}

export function cmssy(token, settings) {
  const id = settings?.CMSSY_WORKSPACE_ID;
  required(
    typeof id === "string" && /^[a-f0-9]{24}$/.test(id),
    "Set CMSSY_WORKSPACE_ID from Settings > Workspace",
  );
  const parts = /^ci_([a-f0-9]{24})_([a-f0-9]{24})_[a-zA-Z0-9_-]{43}$/.exec(
    token,
  );
  required(parts, "Set CMSSY_TOKEN to an integration key (ci_)");
  required(parts[1] === id, "Cmssy workspace mismatch");
  return {
    integrationId: parts[2],
    ...client(
      token,
      hosted,
      { "x-workspace-id": id },
      settings.CMSSY_ALLOW_WRITES === "on",
    ),
  };
}

// Only for the separate synthetic staging acceptance test. Never selected by the CLI.
export function stagingFixture(token) {
  required(token, "Missing staging token");
  return client(token, "https://api.cmssy.dev/graphql", {}, true);
}

function client(token, endpoint, headers, write) {
  async function call(query, variables) {
    required(
      write || query.startsWith("query("),
      "Set CMSSY_ALLOW_WRITES=on only in a dedicated test workspace",
    );
    const { res, data } = await request(endpoint, {
      method: "POST",
      headers: {
        ...headers,
        authorization: "Bearer " + token,
        "content-type": "application/json",
      },
      body: JSON.stringify({ query, variables }),
    });
    const problem = data?.errors?.[0];
    if (
      res.ok &&
      data?.errors?.length === 1 &&
      problem?.path?.join(".") === "order.recordPayment" &&
      problem.extensions?.code === "BAD_USER_INPUT" &&
      problem.message ===
        "paidAt cannot be earlier than the workspace's creation"
    )
      throw Object.assign(new Error("Payment predates workspace"), {
        code: "PAYMENT_BEFORE_WORKSPACE",
      });
    if (problem?.extensions?.code === "CONFLICT")
      throw Object.assign(Error("Cmssy conflict"), { code: "CONFLICT" });
    if (!res.ok || !data?.data || data.errors?.length)
      throw Error(
        "Cmssy " +
          res.status +
          " " +
          (data?.errors?.[0]?.extensions?.code ?? "failed"),
      );
    return data.data;
  }
  const fields =
    "id saleId status blocked orderId account channelId lines{lineId quantity recordId variantId sku problem}";
  const fieldsFor = (channel) =>
    channel
      ? fields.replace("problem}", "problem offerSource{status}}")
      : fields;
  return {
    reportSync: async (variables) => {
      const data = await call(
        "mutation($area:IntegrationSyncArea!,$result:IntegrationSyncResult!,$count:Int!){integration{reportSync(area:$area,result:$result,count:$count)}}",
        variables,
      );
      required(data.integration?.reportSync === true, "Report rejected");
    },
    result: async (account, id, channel = false) =>
      (
        await call(
          "query($source:SaleSourceInput!,$id:String!){salesImport{result(source:$source,saleId:$id){" +
            fieldsFor(channel) +
            "}}}",
          { source: { marketplace: "allegro", account }, id },
        )
      ).salesImport.result,
    check: async (d) =>
      (
        await call(
          "query($d:SaleDocumentInput!){salesImport{check(document:$d){imported status}}}",
          { d },
        )
      ).salesImport.check,
    import: async (d, channel = false) =>
      (
        await call(
          "mutation($d:SaleDocumentInput!){salesImport{import(document:$d,stock:{mode:LOCAL}){" +
            fieldsFor(channel) +
            "}}}",
          { d },
        )
      ).salesImport.import,
    recordPayment: async (input) =>
      (
        await call(
          "mutation($input:RecordOrderPaymentInput!){order{recordPayment(input:$input){id paymentStatus}}}",
          { input },
        )
      ).order.recordPayment,
    details: async (id) =>
      (
        await call(
          "query($id:ID!){order{get(id:$id){id state currency total paymentStatus}}}",
          { id },
        )
      ).order.get,
    cancel: async (id) =>
      (
        await call(
          "mutation($id:ID!){order{cancel(input:{orderId:$id}){id}}}",
          { id },
        )
      ).order.cancel,
    state: async (id) =>
      (await call("query($id:ID!){order{get(id:$id){id state}}}", { id })).order
        .get.state,
    product: async (id) =>
      (
        await call(
          "query($id:ID!){product{byIds(ids:[$id]){id sku hasVariants}}}",
          { id },
        )
      ).product.byIds[0],
    stock: async (target) =>
      (
        await call(
          "query($target:StockTargetInput!){inventory{get(target:$target){recordId variantId tracked available withdrawn stale owner}}}",
          { target },
        )
      ).inventory.get,
  };
}
