export function isService(item, profile = {}) {
  return /servi|consulta|agend|atendimento/i.test(String(item?.itemType || '')) ||
    /consulta|servi|atendimento|avalia|sess[aã]o/i.test(`${item?.name || ''} ${item?.category || ''}`) ||
    (item?.trackStock !== true && (profile?.business?.businessModel === 'servicos' ||
      /advocacia|cl[ií]nica|est[eé]tica|odontologia|psicolog|consultoria/i.test(String(profile?.business?.segment || ''))));
}
