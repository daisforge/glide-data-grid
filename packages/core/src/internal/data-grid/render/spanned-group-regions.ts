export interface SpannedGroupRegionCols {
    readonly level: number;
    readonly startCol: number;
    readonly endCol: number;
}

// Для полной модели терминальные регионы не пересекаются. Индекс живёт
// ровно столько, сколько массив регионов, и не меняет порядок обхода для рендера.
const regionIndex = new WeakMap<readonly SpannedGroupRegionCols[], readonly SpannedGroupRegionCols[] | null>();

/** Регион слитой группы, покрывающий колонку `col` на групп-уровне `level` (или ниже него). */
export function findSpannedGroupRegion(
    regions: readonly SpannedGroupRegionCols[],
    col: number,
    level: number
): SpannedGroupRegionCols | undefined {
    if (regions.length > 32) {
        let sorted = regionIndex.get(regions);
        if (sorted === undefined) {
            const index = [...regions].sort((a, b) => a.startCol - b.startCol);
            // При штатном DnD sourceIndex может идти не по порядку.
            sorted = index.some((r, i) => r.endCol < r.startCol || (i > 0 && index[i - 1].endCol >= r.startCol))
                ? null
                : index;
            regionIndex.set(regions, sorted);
        }
        if (sorted !== null) {
            let lo = 0;
            let hi = sorted.length;
            while (lo < hi) {
                const mid = Math.floor((lo + hi) / 2);
                if (sorted[mid].endCol < col) lo = mid + 1;
                else hi = mid;
            }
            const match = sorted[lo];
            return match !== undefined && match.startCol <= col && match.level <= level ? match : undefined;
        }
    }
    return regions.find(r => r.level <= level && r.startCol <= col && r.endCol >= col);
}
