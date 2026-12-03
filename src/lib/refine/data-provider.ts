import type { DataProvider, HttpError } from "@refinedev/core"

const API_BASE = "/api/admin"

function resourceUrl(resource: string, id?: string | number) {
  return id != null ? `${API_BASE}/${resource}/${id}` : `${API_BASE}/${resource}`
}

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...options,
    headers: { "Content-Type": "application/json", ...(options?.headers ?? {}) },
  })
  const text = await res.text()
  let json: Record<string, unknown> | null = null
  if (text) {
    try {
      json = JSON.parse(text) as Record<string, unknown>
    } catch {
      json = null
    }
  }
  if (!res.ok) {
    const msg =
      (typeof json?.error === "string" && json.error) ||
      (typeof json?.message === "string" && json.message) ||
      (text.trim() && !text.trim().startsWith("<") ? text.trim().slice(0, 200) : null) ||
      `请求失败 (HTTP ${res.status})`
    const err: Error & HttpError = Object.assign(new Error(msg), { statusCode: res.status })
    throw err
  }
  return (json ?? {}) as T
}

export const dataProvider: DataProvider = {
  getList: async ({ resource, pagination, filters, sorters }) => {
    const page = pagination?.currentPage ?? 1
    const pageSize = pagination?.pageSize ?? 20
    const params = new URLSearchParams({
      current: String(page),
      pageSize: String(pageSize),
    })
    if (filters?.length) {
      for (const f of filters) {
        if ("field" in f && f.value != null && f.value !== "") {
          params.set(f.field, String(f.value))
        }
      }
    }
    if (sorters?.length) {
      params.set("sort", sorters[0].field)
      params.set("order", sorters[0].order)
    }
    const json = await request<{ data: unknown[]; total: number }>(
      `${resourceUrl(resource)}?${params}`
    )
    return { data: json.data as never[], total: json.total ?? json.data.length }
  },

  getOne: async ({ resource, id }) => {
    const json = await request<{ data: unknown }>(`${resourceUrl(resource, id)}`)
    return { data: json.data as never }
  },

  create: async ({ resource, variables }) => {
    const json = await request<{ data: unknown }>(resourceUrl(resource), {
      method: "POST",
      body: JSON.stringify(variables),
    })
    return { data: json.data as never }
  },

  update: async ({ resource, id, variables, meta }) => {
    const method =
      typeof (meta as { method?: unknown } | undefined)?.method === "string"
        ? String((meta as { method: string }).method)
        : "PUT"
    const json = await request<{ data: unknown }>(resourceUrl(resource, id), {
      method,
      body: JSON.stringify(variables),
    })
    return { data: json.data as never }
  },

  deleteOne: async ({ resource, id }) => {
    const json = await request<{ data: unknown }>(resourceUrl(resource, id), {
      method: "DELETE",
    })
    return { data: json.data as never }
  },

  getApiUrl: () => API_BASE,
}
