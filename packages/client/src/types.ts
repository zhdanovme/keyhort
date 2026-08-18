export interface Key {
  id: string;
  description: string;
}

export interface SaveResult {
  id: string;
  revision: number;
  saved: true;
}

export interface Catalog {
  list(signal?: AbortSignal): Promise<Key[]>;
}

export interface Retriever {
  retrieve(
    secretID: string,
    reason: string,
    signal?: AbortSignal,
  ): Promise<string>;
}

export interface Saver {
  save(
    secretID: string,
    description: string,
    value: string,
    signal?: AbortSignal,
  ): Promise<SaveResult>;
}
