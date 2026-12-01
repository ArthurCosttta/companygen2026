const MATERIAL = /\b(linho|algod[aã]o|couro|seda|viscose|poli[eé]ster|l[aã])\b/i;
const GENERAL_MATERIAL_CLAIM = /\b(?:[Aa]s|[Tt]odas as) pe[çc]as (?:s[aã]o|t[eê]m|tem) [^.]*\b(?:linho|algod[aã]o|couro|seda|viscose|poli[eé]ster|l[aã])\b[^.]*\./g;

export function repairWhatsappMaterialGeneralizations(pack, storeBrief) {
  const materials = new Set((storeBrief?.catalogo || []).flatMap((item) => {
    const match = `${item.nome || ''} ${item.descricao || ''}`.match(MATERIAL);
    return match ? [match[1].toLocaleLowerCase('pt-BR')] : [];
  }));
  if (materials.size < 2) return { pack, repairs: [] };
  const repairs = [];
  const groups = ['padroes', 'especificasDaPagina', 'objecoes'];
  const next = { ...pack };
  for (const group of groups) {
    next[group] = pack[group].map((item) => ({
      ...item,
      baloes: item.baloes.map((balloon) => {
        const revised = balloon.replace(GENERAL_MATERIAL_CLAIM, 'As peças têm composições diferentes; posso detalhar cada item da coleção.');
        if (revised !== balloon) repairs.push(item.id);
        return revised;
      }),
    }));
  }
  return { pack: next, repairs };
}
