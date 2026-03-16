export interface ApiResponse<TResource, TMeta = undefined> {
  resource: TResource;
  meta?: TMeta;
  message?: string;
}

export interface ApiRequest<TResource> {
  resource: TResource;
}

export type QueryParam = Record<string, string | number | boolean | undefined>;
