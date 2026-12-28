import type { PropertyDetail } from "../shared/types";
import { agentPhotoCreateSchema } from "../shared/validation";
import { asString, hashText, parseJson, stableJson } from "./db";
import type { Row } from "./db";
import { ConflictError } from "./errors";
import { parseWithSchema } from "./http";
import type { Repository } from "./repository";

interface StoredPhotoMutation {
  property: PropertyDetail;
  photo_id: string;
}

export interface PropertyPhotoMutation extends StoredPhotoMutation {
  replayed: boolean;
}

export class PropertyPhotoService {
  constructor(
    private readonly db: D1Database,
    private readonly repository: Repository,
  ) {}

  private async replay(
    key: string,
    requestHash: string,
  ): Promise<PropertyPhotoMutation | null> {
    const row = await this.db
      .prepare("SELECT * FROM idempotency_keys WHERE key = ?")
      .bind(key)
      .first<Row>();
    if (!row) return null;
    if (asString(row.request_hash) !== requestHash) {
      throw new ConflictError(
        "Clé d’idempotence déjà utilisée avec un autre corps",
      );
    }
    const stored = parseJson<Partial<StoredPhotoMutation>>(
      row.response_json,
      {},
    );
    if (typeof stored.photo_id !== "string" || !stored.property) {
      throw new ConflictError(
        "L’ajout initial de la photo est encore en cours",
      );
    }
    return {
      property: stored.property,
      photo_id: stored.photo_id,
      replayed: true,
    };
  }

  async add(input: unknown): Promise<PropertyPhotoMutation> {
    const valid = parseWithSchema(input, agentPhotoCreateSchema);
    const requestHash = await hashText(stableJson(valid));
    const key = `property-photo:${valid.idempotency_key}`;
    const existing = await this.replay(key, requestHash);
    if (existing) return existing;

    let property: PropertyDetail;
    try {
      property = await this.repository.addPhoto(
        valid.id,
        {
          version: valid.version,
          url_id: valid.url_id,
          detection_id: valid.detection_id,
          url: valid.url,
          caption: valid.caption,
          position: valid.position,
        },
        {
          author: "agent",
          idempotencyKey: key,
          requestHash,
          setAsCover: valid.set_as_cover,
        },
      );
    } catch (error) {
      const concurrent = await this.replay(key, requestHash);
      if (concurrent) return concurrent;
      throw error;
    }

    const photo = property.photos.find(
      (candidate) =>
        candidate.url === valid.url && candidate.author === "agent",
    );
    if (!photo) throw new ConflictError("La photo ajoutée est introuvable");
    const stored: StoredPhotoMutation = {
      property,
      photo_id: photo.id,
    };
    const updated = await this.db
      .prepare("UPDATE idempotency_keys SET response_json = ? WHERE key = ?")
      .bind(JSON.stringify(stored), key)
      .run();
    if (updated.meta.changes !== 1)
      throw new ConflictError("La trace d’idempotence de la photo est absente");
    return { ...stored, replayed: false };
  }
}
