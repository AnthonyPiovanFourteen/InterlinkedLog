import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider, useAuth } from "../use-auth";

const USER = {
  id: "u1",
  name: "Admin",
  email: "admin@interlinked.io",
  role: "Admin",
  company_id: "c1",
  status: "Ativo",
};

type MockResponse = { ok: boolean; status?: number; json: unknown };

function response({ ok, status, json }: MockResponse) {
  return {
    ok,
    status: status ?? (ok ? 200 : 500),
    json: async () => json,
  };
}

function mockFetch(...responses: MockResponse[]) {
  const fn = vi.fn();
  for (const item of responses) fn.mockResolvedValueOnce(response(item));
  vi.stubGlobal("fetch", fn);
  return fn;
}

function renderAuth() {
  return renderHook(() => useAuth(), { wrapper: AuthProvider });
}

describe("useAuth", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("login sets user from the cookie session response", async () => {
    mockFetch(
      { ok: false, status: 401, json: { message: "Token não informado" } },
      { ok: true, json: { user: USER } },
    );
    const { result } = renderAuth();
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.login("admin@interlinked.io", "admin123");
    });

    expect(result.current.user).toEqual(USER);
    expect(result.current.isAdmin).toBe(true);
    expect(localStorage.getItem("token")).toBeNull();
  });

  it("logout clears the user", async () => {
    mockFetch({ ok: true, json: USER }, { ok: true, json: {} });

    const { result } = renderAuth();
    await waitFor(() => expect(result.current.user).toEqual(USER));

    await act(async () => {
      await result.current.logout();
    });

    expect(result.current.user).toBeNull();
  });

  it("restores the session from the httpOnly cookie via /me", async () => {
    mockFetch({ ok: true, json: USER });

    const { result } = renderAuth();

    await waitFor(() => expect(result.current.user).toEqual(USER));
    expect(result.current.loading).toBe(false);
  });

  it("clears the user when /me rejects the session", async () => {
    mockFetch({ ok: false, status: 401, json: { message: "Token inválido ou expirado" } });

    const { result } = renderAuth();

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.user).toBeNull();
  });

  it("isAdmin is false for non-admin role", async () => {
    mockFetch(
      { ok: false, status: 401, json: { message: "Token não informado" } },
      { ok: true, json: { user: { ...USER, role: "Usuário" } } },
    );
    const { result } = renderAuth();
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.login("marina@interlinked.io", "admin123");
    });

    expect(result.current.isAdmin).toBe(false);
  });
});
