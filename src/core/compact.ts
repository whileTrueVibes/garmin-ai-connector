/**
 * Shrinks Garmin responses before they reach the model:
 * - drops null / undefined / empty values,
 * - drops identifiers and social fields about the account and other people,
 * - drops GPS coordinates (they can reveal where the user lives),
 * - drops per-minute sample arrays unless the caller asked for samples.
 */

const ALWAYS_DROP = new Set([
	// Account identifiers
	"userProfilePK",
	"userProfilePk",
	"userProfileId",
	"userProfileUUID",
	"uuid",
	"ownerId",
	"ownerDisplayName",
	"ownerFullName",
	"ownerProfileImageUrlSmall",
	"ownerProfileImageUrlMedium",
	"ownerProfileImageUrlLarge",
	"displayName",
	// Other people
	"activityLikeDisplayNames",
	"activityLikeFullNames",
	"activityLikeProfileImageUrls",
	"activityLikeAuthors",
	"comments",
	"likedByUser",
	"commentedByUser",
	"requestorRelationship",
	// Location
	"startLatitude",
	"startLongitude",
	"endLatitude",
	"endLongitude",
	// Media links
	"videoUrl",
]);

/** Large time-series arrays, kept only when samples are requested. */
const SAMPLE_KEYS = new Set([
	"heartRateValues",
	"heartRateValueDescriptors",
	"abnormalHRValuesArray",
	"bodyBatteryValuesArray",
	"bodyBatteryValueDescriptorDTOList",
	"hrvReadings",
	"spO2SingleValues",
	"spO2SingleValuesDescriptorList",
	"spO2HourlyAverages",
	"spO2HourlyAveragesDescriptorList",
	"monitoringEnvironmentValues",
	"monitoringEnvironmentValuesDescriptorList",
]);

export interface CompactOptions {
	includeSamples?: boolean;
}

export function compact(value: unknown, opts: CompactOptions = {}): unknown {
	if (Array.isArray(value)) {
		const items = value
			.map((v) => compact(v, opts))
			.filter((v) => v !== undefined);
		return items.length ? items : undefined;
	}
	if (value !== null && typeof value === "object") {
		const out: Record<string, unknown> = {};
		for (const [k, v] of Object.entries(value)) {
			if (ALWAYS_DROP.has(k)) continue;
			if (!opts.includeSamples && SAMPLE_KEYS.has(k)) continue;
			const c = compact(v, opts);
			if (c !== undefined) out[k] = c;
		}
		return Object.keys(out).length ? out : undefined;
	}
	if (value === null || value === undefined || value === "") return undefined;
	return value;
}
