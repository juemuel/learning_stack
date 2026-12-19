import { readFile } from "node:fs/promises";
import type { CourseCatalog, ResolvedLegacyAsset } from "../../shared/api-contracts.js";

/**
 * Reads legacy course HTML discovered by the catalog. No public method accepts an
 * absolute or relative filesystem path: callers only ever pass course and asset IDs,
 * and only files registered during discovery can be resolved.
 */
export class LegacyAssetService {
  constructor(private readonly catalog: CourseCatalog) {}

  async resolve(courseId: string, assetId: string): Promise<ResolvedLegacyAsset | null> {
    return this.catalog.getLegacyAsset(courseId, assetId);
  }

  async readHtml(courseId: string, assetId: string): Promise<string | null> {
    const asset = await this.catalog.getLegacyAsset(courseId, assetId);
    if (!asset) return null;
    return readFile(asset.absolutePath, "utf8");
  }
}
