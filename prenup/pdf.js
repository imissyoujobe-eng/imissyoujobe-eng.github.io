(function(){
// Builds the agreement PDF from the user's answers and the state rules, in English or Spanish.
// opts.lang: 'en' (default) or 'es'. The Spanish text is a translation for the couple's understanding;
// the instructions recommend also keeping the English copy, since US courts work in English.
const PDFDocument = typeof window !== 'undefined' ? window.PDFDocument : require('pdfkit');

const money = (n) => '$' + Number(n || 0).toLocaleString('en-US');
const fmtDate = (d, lang) => {
  if (!d) return '____________';
  const dt = new Date(d + 'T12:00:00');
  return isNaN(dt) ? d : dt.toLocaleDateString(lang === 'es' ? 'es-US' : 'en-US', { year: 'numeric', month: 'long', day: 'numeric' });
};

// "King" -> "King County"; names that already say County, City, Borough, Census Area or Parish stay as they are.
// Louisiana has parishes. In Spanish: "condado de King".
function countyLabel(c, code, lang) {
  if (!c) return '';
  const full = /(county|city|borough|census area|parish|municipality)$/i.test(c) || code === 'DC';
  if (lang === 'es') return full ? c : (code === 'LA' ? 'parroquia de ' : 'condado de ') + c;
  return full ? c : c + (code === 'LA' ? ' Parish' : ' County');
}
const cap = (x) => x.charAt(0).toUpperCase() + x.slice(1);

// State text in the chosen language (falls back to English when a translation is missing).
function stateText(st, lang) {
  const es = lang === 'es' && st.es ? st.es : null;
  return {
    name: (es && es.name) || st.name,
    warnings: es ? es.warnings : st.warnings,
    filingText: (es && es.filingText) || st.filing.text,
    postnupRules: (es && es.postnupRules) || st.postnupRules
  };
}

const T = {
  en: {
    title: (pre) => pre ? 'PRENUPTIAL AGREEMENT' : 'POSTNUPTIAL AGREEMENT',
    place: (s, county) => `State of ${s}${county ? ' · ' + county : ''}`,
    opening: (pre, a) => `This ${pre ? 'Prenuptial' : 'Postnuptial'} Agreement ("Agreement") is made on ____________, 20____, between ${a.aName}, of ${a.aAddress}, and ${a.bName}, of ${a.bAddress}.`,
    purpose: ['Purpose', (pre, A, B, date) => pre
      ? `${A} and ${B} (together, "the Parties") plan to marry on or about ${date}. They make this Agreement to decide now how their property, debts and support will be handled if the marriage ends by divorce, separation or death. This Agreement takes effect only when the Parties marry.`
      : `${A} and ${B} (together, "the Parties") were married on ${date}. They make this Agreement to decide how their property, debts and support will be handled if the marriage ends by divorce, separation or death. This Agreement takes effect when both Parties have signed it.`],
    disclosure: ['Full disclosure', (A, B) => `Each Party has given the other a fair and reasonable disclosure of their property, income and debts, summarized in Schedule A (${A}) and Schedule B (${B}). Each Party had the chance to ask questions and request more information before signing.`],
    separate: ['Separate property', {
      separate: (pre) => `All property each Party owned before the ${pre ? 'marriage' : 'date of marriage'}, including the items listed in that Party's Schedule, and all gifts and inheritances received by one Party at any time, is that Party's separate property. It stays separate even if it is used for the family or held in a joint account, unless the owner states otherwise in a signed writing.`,
      shared: () => `Property each Party owned before the marriage, as listed in the Schedules, will be treated as shared marital property and divided equally if the marriage ends.`
    }],
    growth: ['Growth in value', {
      owner: `Any increase in value of a Party's separate property, including increases from the work or effort of either Party, stays that Party's separate property.`,
      shared: `Any increase in value of a Party's separate property during the marriage will be shared equally by the Parties.`
    }],
    income: ['Income and property during the marriage', {
      state: (s, cp) => `Income earned and property acquired during the marriage will be treated according to the law of ${s}${cp ? ', which is a community property state' : ''}.`,
      separate: () => `Income each Party earns during the marriage, and property bought with that income, is that Party's separate property. Property titled in both names is owned equally.`,
      shared: () => `All income earned and property acquired by either Party during the marriage is shared marital property, owned equally, regardless of whose name it is in.`
    }],
    business: ['Business interests', (b) => `The following business interests remain the separate property of the owning Party, including their growth in value: ${b}`],
    home: 'Residence',
    shortMarriage: ['Short marriage', (n, pre) => `If either Party files for divorce, dissolution or legal separation within ${n} year${n === 1 ? '' : 's'} after ${pre ? 'the date of the marriage' : 'the date of this Agreement'}, then, notwithstanding anything else in this Agreement about property: (a) each Party keeps only the property that Party brought into the marriage, together with any growth in its value; (b) property acquired during the marriage belongs to the Party who earned it or in whose sole name it is held; and (c) property held in both names is divided equally. Neither Party will have any other claim to the other Party's property. This section covers property only. It does not change the Spousal support section of this Agreement.`],
    debts: ['Debts', {
      own: `Each Party remains solely responsible for debts they had before the marriage, including those listed in their Schedule, and will protect the other Party from any claim on those debts.`,
      shared: `The Parties will share responsibility for debts each had before the marriage.`
    }],
    support: ['Spousal support', {
      law: (s) => `This Agreement does not change either Party's right to ask for spousal support (alimony). Support, if any, will be decided under the law of ${s}.`,
      waive: () => `Each Party gives up any right to spousal support, alimony or maintenance from the other, now and in the future, to the fullest extent the law allows.`,
      limit: (s, d) => `Spousal support, alimony or maintenance will be limited as follows: ${d || '[describe]'}.`
    }],
    death: ['Death of a Party', {
      waive: `Each Party gives up all rights to the other's estate that they would have only because of the marriage, including any elective share, homestead, family allowance and right to serve as administrator. Either Party may still leave property to the other by will or beneficiary designation.`,
      keep: `This Agreement does not change either Party's rights to inherit from the other under the law or under any will.`
    }],
    children: ['Children', `Nothing in this Agreement decides child support, custody or parenting time. Those matters are always decided based on the best interests of the child at the time.`],
    extra: 'Additional notes and terms',
    gives: { separate: "a share of the other Party's separate property", income: "a share of the other Party's income and what is bought with it during the marriage", growth: "a share of any growth in value of the other Party's separate property", waive: 'spousal support (alimony)', limit: 'spousal support above the limit stated above', death: 'inheritance rights such as an elective share', short: 'in a short marriage, a share of property acquired during the marriage in the other Party\'s name' },
    rights: ['Rights each Party is giving up', (s, g) => g.length
      ? `In plain language: by signing, each Party may be giving up rights they would otherwise have under ${s} law, including ${g.join('; ')}. Each Party understands this.`
      : `This Agreement mostly follows ${s} law. Each Party understands which rights it changes, as described above.`],
    advisedBy: (n, l) => `${n} was advised by ${l}.`,
    advice: ['Legal advice', (c) => `Each Party was told they may have their own independent lawyer review this Agreement before signing. ${c || 'Each Party chose to sign without a lawyer, and does so knowingly.'} Each Party signs voluntarily, free of pressure, and understands this Agreement.`],
    law: ['Governing law', (s, statute) => `This Agreement is governed by the law of the State of ${s}${statute ? ` (${statute})` : ''}, regardless of where the Parties later live.`],
    severability: ['Severability', `If a court finds any part of this Agreement unenforceable, the rest of the Agreement stays in effect.`],
    entire: ['Entire agreement', (notary) => `This is the Parties' complete agreement on these subjects. It can be changed or revoked only by a written agreement signed by both Parties${notary ? ' and notarized' : ''}.`],
    signatures: 'SIGNATURES',
    signIntro: 'By signing below, each Party confirms they have read and understand this Agreement and the Schedules, made a full disclosure, and sign voluntarily.',
    sigLine: '_____________________________________        Date: _______________',
    witness: (n) => `Witness ${n}: _____________________________   Printed name: ____________________`,
    notaryTitle: 'NOTARY ACKNOWLEDGMENT',
    esignedOn: (d) => `Signed electronically on ${d}`,
    esignNoNotary: 'This Agreement was signed electronically, so it has no notary acknowledgment. If you also want it notarized (recommended), print it and both sign it again in front of a notary.',
    auditTitle: 'ELECTRONIC SIGNATURE RECORD',
    auditIntro: 'Both Parties agreed to sign this Agreement electronically and that their electronic signatures have the same effect as handwritten signatures.',
    auditParty: (n, when, how) => `${n}: agreed to sign electronically and signed on ${when}. ${how}`,
    auditHow: 'Signed by drawing on the screen after typing their full legal name.',
    auditDevice: (d) => `Device: ${d}`,
    auditHash: (h) => `Fingerprint (SHA-256) of the unsigned Agreement: ${h}`,
    notaryOptional: (s) => `(Not required in ${s}, but strongly recommended: it confirms who signed and makes this agreement much harder to challenge later.)`,
    notaryPlace: (s) => `State of ${s}, County of ____________________`,
    notaryText: (n) => `On ____________, 20____, before me, the undersigned notary public, personally appeared ${n}, proven to me on the basis of satisfactory evidence to be the person whose name is signed on this Agreement, and acknowledged that they signed it voluntarily.`,
    notarySign: 'Notary signature: _________________________   My commission expires: __________   (Seal)',
    waiverTitle: 'NOTICE OF WAIVER OF RIGHTS AND WAIVER OF INDEPENDENT COUNSEL',
    waiverImportant: 'IMPORTANT: READ BEFORE SIGNING.',
    waiverText: (n, s) => `I, ${n}, understand that this Agreement changes rights I would otherwise have under ${s} law, including rights described in the section "Rights each Party is giving up." I was told I have the right to have my own independent lawyer review this Agreement. I am choosing not to, knowingly and voluntarily. I received a written explanation of the terms and effect of this Agreement in a language I read well.`,
    waiverPrepared: 'This Agreement and explanation were prepared by: ______________________________________',
    waiverLang: 'Language of the explanation: ____________________   Date I received the final Agreement: ____________',
    schedule: (l, n) => `SCHEDULE ${l}: FINANCIAL DISCLOSURE OF ${n.toUpperCase()}`,
    yearly: 'Yearly income', assets: 'Property and assets', debtsH: 'Debts', none: 'None listed.', initials: 'Initials',
    howTo: (s) => `How to sign and file in ${s}`,
    keep: 'Keep these instruction pages; they are not part of the agreement.',
    rulesToKnow: (s) => `${s} rules to know`,
    postnupPrefix: 'Postnuptial agreements: ',
    checklist: 'Signing checklist', filingH: 'Filing and storage',
    waitWedding: (n) => `Sign at least ${n} days before the wedding. Earlier is better.`,
    waitSigning: (n) => `Wait at least ${n} full calendar days after you both receive this final version before you sign. Write down the date you received it.`,
    waitPost: 'Give each other time to review it before signing.',
    waitPre: 'Give each other time to review. Signing well before the wedding (30+ days is common) makes the agreement much harder to challenge.',
    read: 'Both of you read the full agreement and the Schedules. Make sure every name, number and description is correct.',
    postnupLawyers: (s) => `In ${s}, each spouse must have their own separate lawyer for a postnuptial agreement. Do not sign until both lawyers have reviewed it.`,
    lawyer: "Strongly consider having each person's own lawyer review it. This is the single best protection against the agreement being thrown out later.",
    notaryReq: 'Sign in front of a notary public (required in your state). Both of you bring a government photo ID. Do not sign before you are in front of the notary.',
    notaryVault: (has, price) => has
      ? 'You have our secure document vault, so use it: on the day you sign, each of you writes and signs a short note declaring that you took part in this agreement that day, signed it of your own free will, and that it reflects your wishes (for example: "I, [full name], signed this agreement on [date] of my own free will, and it reflects my wishes."). Upload the notes with your signed agreement using your vault code. We hold them, exactly as uploaded, from that day on. That gives you a dated record that helps show the agreement was signed when and how you say it was.'
      : `Life happens and things get lost. If you choose not to have a notary stamp, we strongly recommend our secure document vault, for a simple one-time fee${price ? ' of ' + price : ''}. On the day you sign, each of you writes and signs a short note declaring that you took part in this agreement that day, signed it of your own free will, and that it reflects your wishes (for example: "I, [full name], signed this agreement on [date] of my own free will, and it reflects my wishes."). Upload the notes with your signed agreement. We hold them, exactly as uploaded, from that day on, so you have a dated record that helps show the agreement was signed when and how you say it was. It could save you a lot of money, trouble and headaches down the road. You can add the vault any time in the app.`,
    notaryRec: 'Sign in front of a notary public. A notary is not required in your state, but we recommend it: the notary confirms who signed, which makes the agreement much harder to challenge later and saves you hassle down the road. Both of you bring a government photo ID.',
    witnesses: (n) => `Have ${n} adult witnesses who are not related to you and are not named in the agreement watch you both sign, and have them sign the witness lines.`,
    initialPages: 'Each of you initials the bottom of every page, including the Schedules.',
    copies: 'Make copies. Each of you keeps a signed original in a safe place.',
    recordRule: (s, t) => `${s} recording rule: ${t}`,
    noFile: (county) => `Do not file it with a court and do not attach it to your marriage license. The ${county || 'county'} clerk does not need a copy. Keep the signed originals.`,
    recordSays: (s, t) => `What ${s} says about recording: ${t}`,
    estate: 'Give a copy to your estate-planning lawyer, and update wills and beneficiary designations so they match this agreement.',
    languageNote: null,
    disclaimer: (verified) => 'This document was prepared from your answers by a self-help document service. We are not a law firm and do not give legal advice. Laws change and vary by state and county; a court may refuse to enforce an agreement that was signed under pressure, without full disclosure, or that is very unfair. Having a licensed attorney in your state review the agreement is strongly recommended.' + (verified ? '' : ' State-specific rules for this state are pending legal review.'),
    page: (i, n) => `Page ${i} of ${n}`,
    partyA: 'Party A', partyB: 'Party B',
    pick: 'Check one box. Both Parties initial here: ________  ________',
    fillNone: '(Write "none" if this does not apply.)',
    printedName: 'Printed name: ______________________________',
    countyBlank: 'County: ____________________',
    shortNo: 'We do not want a short-marriage rule.',
    advisedPick: (n, only) => `${n} (check what applies): [   ] was advised by this lawyer: ______________________________.${only ? '' : ' [   ] chose to sign without a lawyer, and does so knowingly.'}`,
    counselPick: 'In this state, giving up or limiting support only holds up if each Party has their own lawyer.',
    rightsMaybe: (g) => `Depending on the boxes checked above, each Party may also be giving up: ${g.join('; ')}.`,
    waiverOnly: 'Sign this page only if you do not have your own lawyer.',
    fillBlanks: 'Some parts were left blank. Before anyone signs, sit down together and fill in every blank line by hand in ink. Where there are choices, check one box and both initial next to it. Write "none" on lines you do not need. Do not sign while anything is still blank.',
    preview: 'PREVIEW'
  },
  es: {
    title: (pre) => pre ? 'ACUERDO PRENUPCIAL' : 'ACUERDO POSNUPCIAL',
    place: (s, county) => `Estado de ${s}${county ? ' · ' + cap(county) : ''}`,
    opening: (pre, a) => `Este Acuerdo ${pre ? 'Prenupcial' : 'Posnupcial'} (el "Acuerdo") se celebra el ____ de ____________ de 20____, entre ${a.aName}, con domicilio en ${a.aAddress}, y ${a.bName}, con domicilio en ${a.bAddress}.`,
    purpose: ['Propósito', (pre, A, B, date) => pre
      ? `${A} y ${B} (juntos, "las Partes") planean casarse alrededor del ${date}. Celebran este Acuerdo para decidir desde ahora cómo se manejarán sus bienes, deudas y manutención si el matrimonio termina por divorcio, separación o muerte. Este Acuerdo entra en vigor solo cuando las Partes se casen.`
      : `${A} y ${B} (juntos, "las Partes") se casaron el ${date}. Celebran este Acuerdo para decidir cómo se manejarán sus bienes, deudas y manutención si el matrimonio termina por divorcio, separación o muerte. Este Acuerdo entra en vigor cuando ambas Partes lo hayan firmado.`],
    disclosure: ['Divulgación completa', (A, B) => `Cada Parte le ha dado a la otra una divulgación justa y razonable de sus bienes, ingresos y deudas, resumida en el Anexo A (${A}) y el Anexo B (${B}). Cada Parte tuvo la oportunidad de hacer preguntas y pedir más información antes de firmar.`],
    separate: ['Bienes propios', {
      separate: (pre) => `Todos los bienes que cada Parte tenía antes del ${pre ? 'matrimonio' : 'día de la boda'}, incluidos los que aparecen en el Anexo de esa Parte, y todos los regalos y herencias que reciba una Parte en cualquier momento, son bienes propios de esa Parte. Siguen siendo propios aunque se usen para la familia o estén en una cuenta conjunta, salvo que el dueño diga lo contrario en un documento firmado.`,
      shared: () => `Los bienes que cada Parte tenía antes del matrimonio, según los Anexos, se considerarán bienes matrimoniales compartidos y se dividirán por partes iguales si el matrimonio termina.`
    }],
    growth: ['Aumento de valor', {
      owner: `Cualquier aumento de valor de los bienes propios de una Parte, incluso si se debe al trabajo o esfuerzo de cualquiera de las Partes, sigue siendo bien propio de esa Parte.`,
      shared: `Cualquier aumento de valor de los bienes propios de una Parte durante el matrimonio se compartirá por partes iguales entre las Partes.`
    }],
    income: ['Ingresos y bienes durante el matrimonio', {
      state: (s, cp) => `Los ingresos obtenidos y los bienes adquiridos durante el matrimonio se tratarán según la ley de ${s}${cp ? ', que es un estado de bienes gananciales' : ''}.`,
      separate: () => `Los ingresos que cada Parte gane durante el matrimonio, y los bienes comprados con esos ingresos, son bienes propios de esa Parte. Los bienes a nombre de ambos pertenecen a los dos por partes iguales.`,
      shared: () => `Todos los ingresos obtenidos y los bienes adquiridos por cualquiera de las Partes durante el matrimonio son bienes matrimoniales compartidos, de ambos por partes iguales, sin importar a nombre de quién estén.`
    }],
    business: ['Negocios', (b) => `Los siguientes negocios siguen siendo bienes propios de la Parte que es dueña, incluido su aumento de valor: ${b}`],
    home: 'Vivienda',
    shortMarriage: ['Matrimonio corto', (n, pre) => `Si alguna de las Partes presenta una demanda de divorcio, disolución o separación legal dentro de ${n} año${n === 1 ? '' : 's'} después de ${pre ? 'la fecha del matrimonio' : 'la fecha de este Acuerdo'}, entonces, sin importar lo que diga este Acuerdo sobre los bienes en otras partes: (a) cada Parte se queda solo con los bienes que trajo al matrimonio, junto con cualquier aumento de su valor; (b) los bienes adquiridos durante el matrimonio pertenecen a la Parte que los ganó o a cuyo nombre exclusivo estén; y (c) los bienes a nombre de ambos se dividen por partes iguales. Ninguna de las Partes tendrá otro reclamo sobre los bienes de la otra. Esta sección cubre solo los bienes. No cambia la sección de Pensión conyugal de este Acuerdo.`],
    debts: ['Deudas', {
      own: `Cada Parte sigue siendo la única responsable de las deudas que tenía antes del matrimonio, incluidas las de su Anexo, y protegerá a la otra Parte de cualquier reclamo por esas deudas.`,
      shared: `Las Partes compartirán la responsabilidad de las deudas que cada una tenía antes del matrimonio.`
    }],
    support: ['Pensión conyugal', {
      law: (s) => `Este Acuerdo no cambia el derecho de ninguna de las Partes a pedir pensión conyugal (alimentos). La pensión, si corresponde, se decidirá según la ley de ${s}.`,
      waive: () => `Cada Parte renuncia a cualquier derecho a recibir pensión conyugal, alimentos o manutención de la otra, ahora y en el futuro, en la mayor medida que permita la ley.`,
      limit: (s, d) => `La pensión conyugal, alimentos o manutención se limitará de la siguiente manera: ${d || '[describir]'}.`
    }],
    death: ['Muerte de una de las Partes', {
      waive: `Cada Parte renuncia a todos los derechos sobre la herencia de la otra que tendría solo por estar casada, incluida cualquier porción legítima (elective share), derecho a la vivienda familiar (homestead), asignación familiar y derecho a ser administrador. Cualquiera de las Partes puede de todos modos dejarle bienes a la otra por testamento o designación de beneficiario.`,
      keep: `Este Acuerdo no cambia los derechos de ninguna de las Partes a heredar de la otra según la ley o según cualquier testamento.`
    }],
    children: ['Hijos', `Nada en este Acuerdo decide la manutención, la custodia ni el tiempo de crianza de los hijos. Esos asuntos siempre se deciden según el interés superior del niño en ese momento.`],
    extra: 'Notas y términos adicionales',
    gives: { separate: 'una parte de los bienes propios de la otra Parte', income: 'una parte de los ingresos de la otra Parte y de lo que se compre con ellos durante el matrimonio', growth: 'una parte de cualquier aumento de valor de los bienes propios de la otra Parte', waive: 'la pensión conyugal (alimentos)', limit: 'la pensión conyugal por encima del límite indicado', death: 'derechos de herencia, como la porción legítima (elective share)', short: 'en un matrimonio corto, una parte de los bienes adquiridos durante el matrimonio a nombre de la otra Parte' },
    rights: ['Derechos a los que renuncia cada Parte', (s, g) => g.length
      ? `En palabras sencillas: al firmar, cada Parte puede estar renunciando a derechos que de otro modo tendría según la ley de ${s}, incluidos: ${g.join('; ')}. Cada Parte lo entiende.`
      : `Este Acuerdo sigue en su mayoría la ley de ${s}. Cada Parte entiende qué derechos cambia, como se describe arriba.`],
    advisedBy: (n, l) => `${n} recibió asesoría de ${l}.`,
    advice: ['Asesoría legal', (c) => `A cada Parte se le informó que puede pedir a su propio abogado independiente que revise este Acuerdo antes de firmar. ${c || 'Cada Parte decidió firmar sin abogado, y lo hace con conocimiento.'} Cada Parte firma voluntariamente, sin presiones, y entiende este Acuerdo.`],
    law: ['Ley aplicable', (s, statute) => `Este Acuerdo se rige por la ley del Estado de ${s}${statute ? ` (${statute})` : ''}, sin importar dónde vivan las Partes después.`],
    severability: ['Divisibilidad', `Si un tribunal decide que alguna parte de este Acuerdo no se puede hacer cumplir, el resto del Acuerdo sigue vigente.`],
    entire: ['Acuerdo completo', (notary) => `Este es el acuerdo completo de las Partes sobre estos temas. Solo se puede cambiar o anular mediante un acuerdo escrito firmado por ambas Partes${notary ? ' y notarizado' : ''}.`],
    signatures: 'FIRMAS',
    signIntro: 'Al firmar abajo, cada Parte confirma que leyó y entiende este Acuerdo y los Anexos, que hizo una divulgación completa y que firma voluntariamente.',
    sigLine: '_____________________________________        Fecha: _______________',
    witness: (n) => `Testigo ${n}: _____________________________   Nombre en letra de molde: __________________`,
    notaryTitle: 'RECONOCIMIENTO ANTE NOTARIO',
    esignedOn: (d) => `Firmado electrónicamente el ${d}`,
    esignNoNotary: 'Este Acuerdo se firmó electrónicamente, por eso no tiene reconocimiento ante notario. Si también quiere notarizarlo (recomendado), imprímalo y fírmenlo de nuevo ante un notario.',
    auditTitle: 'REGISTRO DE FIRMA ELECTRÓNICA',
    auditIntro: 'Ambas Partes aceptaron firmar este Acuerdo electrónicamente y que sus firmas electrónicas tienen el mismo efecto que una firma a mano.',
    auditParty: (n, when, how) => `${n}: aceptó firmar electrónicamente y firmó el ${when}. ${how}`,
    auditHow: 'Firmó dibujando en la pantalla después de escribir su nombre legal completo.',
    auditDevice: (d) => `Dispositivo: ${d}`,
    auditHash: (h) => `Huella digital (SHA-256) del Acuerdo sin firmar: ${h}`,
    notaryOptional: (s) => `(No es obligatorio en ${s}, pero se recomienda mucho: confirma quién firmó y hace que este acuerdo sea mucho más difícil de impugnar después.)`,
    notaryPlace: (s) => `Estado de ${s}, Condado de ____________________`,
    notaryText: (n) => `El ____ de ____________ de 20____, ante mí, el notario público que suscribe, compareció personalmente ${n}, cuya identidad me fue comprobada con evidencia satisfactoria como la persona cuyo nombre aparece firmado en este Acuerdo, y reconoció que lo firmó voluntariamente.`,
    notarySign: 'Firma del notario: _________________________   Mi nombramiento vence: __________   (Sello)',
    waiverTitle: 'AVISO DE RENUNCIA A DERECHOS Y RENUNCIA A ABOGADO INDEPENDIENTE',
    waiverImportant: 'IMPORTANTE: LEA ANTES DE FIRMAR.',
    waiverText: (n, s) => `Yo, ${n}, entiendo que este Acuerdo cambia derechos que de otro modo tendría según la ley de ${s}, incluidos los descritos en la sección "Derechos a los que renuncia cada Parte". Se me informó que tengo derecho a que mi propio abogado independiente revise este Acuerdo. Decido no hacerlo, con conocimiento y voluntariamente. Recibí una explicación escrita de los términos y efectos de este Acuerdo en un idioma que leo bien.`,
    waiverPrepared: 'Este Acuerdo y la explicación fueron preparados por: __________________________________',
    waiverLang: 'Idioma de la explicación: ____________________   Fecha en que recibí el Acuerdo final: ____________',
    schedule: (l, n) => `ANEXO ${l}: DIVULGACIÓN FINANCIERA DE ${n.toUpperCase()}`,
    yearly: 'Ingreso anual', assets: 'Bienes', debtsH: 'Deudas', none: 'No se anotó nada.', initials: 'Iniciales',
    howTo: (s) => `Cómo firmar y registrar en ${s}`,
    keep: 'Guarde estas páginas de instrucciones; no forman parte del acuerdo.',
    rulesToKnow: (s) => `Reglas de ${s} que debe conocer`,
    postnupPrefix: 'Acuerdos posnupciales: ',
    checklist: 'Lista para firmar', filingH: 'Registro y resguardo',
    waitWedding: (n) => `Firmen al menos ${n} días antes de la boda. Mientras antes, mejor.`,
    waitSigning: (n) => `Esperen al menos ${n} días naturales completos después de que ambos reciban esta versión final antes de firmar. Anoten la fecha en que la recibieron.`,
    waitPost: 'Dense tiempo para revisarlo antes de firmar.',
    waitPre: 'Dense tiempo para revisarlo. Firmar con bastante anticipación a la boda (lo común es 30 días o más) hace que el acuerdo sea mucho más difícil de impugnar.',
    read: 'Ambos lean todo el acuerdo y los Anexos. Revisen que cada nombre, número y descripción sea correcto.',
    postnupLawyers: (s) => `En ${s}, cada cónyuge debe tener su propio abogado para un acuerdo posnupcial. No firmen hasta que ambos abogados lo hayan revisado.`,
    lawyer: 'Consideren seriamente que el abogado de cada uno lo revise. Es la mejor protección para que el acuerdo no sea anulado después.',
    notaryReq: 'Firmen ante un notario público (es obligatorio en su estado). Ambos lleven una identificación oficial con foto. No firmen antes de estar frente al notario.',
    notaryVault: (has, price) => has
      ? 'Ustedes tienen nuestra bóveda segura de documentos, así que úsenla: el día que firmen, cada uno escribe y firma una nota breve declarando que participó ese día en este acuerdo, que lo firmó por su propia voluntad y que refleja sus deseos (por ejemplo: "Yo, [nombre completo], firmé este acuerdo el [fecha] por mi propia voluntad, y refleja mis deseos."). Suban las notas junto con su acuerdo firmado usando su código de bóveda. Las guardamos, tal como las suben, desde ese día. Eso les da un registro con fecha que ayuda a demostrar que el acuerdo se firmó cuándo y cómo ustedes dicen.'
      : `La vida pasa y las cosas se pierden. Si deciden no usar el sello de un notario, les recomendamos mucho nuestra bóveda segura de documentos, por un pago único${price ? ' de ' + price : ''}. El día que firmen, cada uno escribe y firma una nota breve declarando que participó ese día en este acuerdo, que lo firmó por su propia voluntad y que refleja sus deseos (por ejemplo: "Yo, [nombre completo], firmé este acuerdo el [fecha] por mi propia voluntad, y refleja mis deseos."). Suban las notas junto con su acuerdo firmado. Las guardamos, tal como las suben, desde ese día, así tienen un registro con fecha que ayuda a demostrar que el acuerdo se firmó cuándo y cómo ustedes dicen. Les puede ahorrar mucho dinero, problemas y dolores de cabeza más adelante. Pueden agregar la bóveda cuando quieran en la app.`,
    notaryRec: 'Firmen ante un notario público. En su estado no se exige notario, pero se lo recomendamos: el notario confirma quién firmó, lo que hace que el acuerdo sea mucho más difícil de impugnar después y le ahorra problemas en el futuro. Ambos lleven una identificación oficial con foto.',
    witnesses: (n) => `Pidan a ${n} testigos adultos que no sean sus familiares ni aparezcan en el acuerdo que los vean firmar a ambos, y que firmen en las líneas de testigos.`,
    initialPages: 'Cada uno ponga sus iniciales al pie de cada página, incluidos los Anexos.',
    copies: 'Saquen copias. Cada uno guarde un original firmado en un lugar seguro.',
    recordRule: (s, t) => `Regla de registro de ${s}: ${t}`,
    noFile: (county) => `No lo presenten ante un tribunal y no lo adjunten a su licencia de matrimonio. La oficina del ${county || 'condado'} no necesita una copia. Guarden los originales firmados.`,
    recordSays: (s, t) => `Lo que dice ${s} sobre el registro: ${t}`,
    estate: 'Denle una copia a su abogado de planificación patrimonial y actualicen sus testamentos y designaciones de beneficiarios para que coincidan con este acuerdo.',
    languageNote: 'Los tribunales de EE. UU. trabajan en inglés. Guarden también la copia en inglés de este acuerdo, con las mismas respuestas, y consideren firmar ambas versiones. Si algún día un tribunal necesita la versión en español, puede pedir una traducción certificada.',
    disclaimer: (verified) => 'Este documento se preparó a partir de sus respuestas por un servicio de documentos de autoayuda. No somos un bufete de abogados y no damos asesoría legal. Las leyes cambian y varían según el estado y el condado; un tribunal puede negarse a hacer cumplir un acuerdo firmado bajo presión, sin divulgación completa o que sea muy injusto. Se recomienda mucho que un abogado con licencia en su estado revise el acuerdo.' + (verified ? '' : ' Las reglas específicas de este estado están pendientes de revisión legal.'),
    page: (i, n) => `Página ${i} de ${n}`,
    partyA: 'Parte A', partyB: 'Parte B',
    pick: 'Marquen una casilla. Ambas Partes ponen sus iniciales aquí: ________  ________',
    fillNone: '(Escriban "ninguno" si no aplica.)',
    printedName: 'Nombre en letra de molde: ______________________________',
    countyBlank: 'Condado: ____________________',
    shortNo: 'No queremos una regla de matrimonio corto.',
    advisedPick: (n, only) => `${n} (marque lo que corresponda): [   ] recibió asesoría de este abogado: ______________________________.${only ? '' : ' [   ] decidió firmar sin abogado, y lo hace con conocimiento.'}`,
    counselPick: 'En este estado, renunciar a la pensión o limitarla solo es válido si cada Parte tiene su propio abogado.',
    rightsMaybe: (g) => `Según las casillas marcadas arriba, cada Parte también puede estar renunciando a: ${g.join('; ')}.`,
    waiverOnly: 'Firme esta página solo si no tiene su propio abogado.',
    fillBlanks: 'Algunas partes quedaron en blanco. Antes de que alguien firme, siéntense juntos y llenen a mano, con tinta, cada línea en blanco. Donde haya opciones, marquen una casilla y ambos pongan sus iniciales al lado. Escriban "ninguno" en las líneas que no necesiten. No firmen mientras quede algo en blanco.',
    preview: 'VISTA PREVIA'
  }
};

// ---------- parts left blank ("Skip this and fill it out after you print it", James 2027-01-01) ----------
// Skipped questions print as blank lines or boxes to check by hand, never as an answer nobody gave.
const LINE = '_'.repeat(76);
const lines = (n) => Array(n).fill(LINE).join('\n');
const empty = (a, k) => !String(a[k] == null ? '' : a[k]).trim();
// Optional questions count as blank only when their page was skipped. Left empty with Next, they mean "none".
const skipped = (a, k) => empty(a, k) && !!(a.__skipped && a.__skipped[k]);
function blanks(a, st) {
  const need = ['county', 'marriageDate', 'aName', 'aAddress', 'aIncome', 'aAssets', 'bName', 'bAddress', 'bIncome', 'bAssets',
    'premaritalProperty', 'maritalIncome', 'appreciation', 'debts', 'death'];
  if (st.supportWaiver !== 'blocked') need.push('support');
  if (a.support === 'limit') need.push('supportDetails');
  if (a.shortMarriage === 'custom') need.push('shortMarriageYears');
  return need.filter((k) => empty(a, k))
    .concat(['aDebts', 'bDebts', 'business', 'home', 'shortMarriage', 'aLawyer', 'bLawyer', 'extra'].filter((k) => skipped(a, k)));
}
// How each person is named in the text: their name, or "Party A" / "Party B" until it is written in.
const nameA = (a, L) => (empty(a, 'aName') ? L.partyA : a.aName);
const nameB = (a, L) => (empty(a, 'bName') ? L.partyB : a.bName);
const withBlanks = (a, L) => ({
  aName: empty(a, 'aName') ? `______________________________ ("${L.partyA}")` : a.aName,
  bName: empty(a, 'bName') ? `______________________________ ("${L.partyB}")` : a.bName,
  aAddress: empty(a, 'aAddress') ? '_'.repeat(50) : a.aAddress,
  bAddress: empty(a, 'bAddress') ? '_'.repeat(50) : a.bAddress
});
const placeText = (a, L, S, lang) => L.place(S.name, countyLabel(a.county, a.state, lang) || L.countyBlank);

function buildClauses(a, st, lang = 'en') {
  const L = T[lang] || T.en, S = stateText(st, lang);
  const pre = a.agreementType !== 'postnup';
  const A = nameA(a, L), B = nameB(a, L);
  const choose = (...opts) => [L.pick].concat(opts.map((o) => '[   ]  ' + o)).join('\n');
  const c = [];
  c.push([L.purpose[0], L.purpose[1](pre, A, B, fmtDate(a.marriageDate, lang))]);
  c.push([L.disclosure[0], L.disclosure[1](A, B)]);
  const sep = L.separate[1], grow = L.growth[1], inc = L.income[1], debt = L.debts[1], sup = L.support[1], dth = L.death[1];
  c.push([L.separate[0], sep[a.premaritalProperty] ? sep[a.premaritalProperty](pre) : choose(sep.separate(pre), sep.shared(pre))]);
  c.push([L.growth[0], grow[a.appreciation] || choose(grow.owner, grow.shared)]);
  const incText = (k) => inc[k](S.name, st.communityProperty);
  c.push([L.income[0], inc[a.maritalIncome] ? incText(a.maritalIncome) : choose(incText('state'), incText('separate'), incText('shared'))]);
  if (a.business) c.push([L.business[0], L.business[1](a.business)]);
  else if (skipped(a, 'business')) c.push([L.business[0], `${L.business[1]('')}\n${lines(2)}\n${L.fillNone}`]);
  if (a.home) c.push([L.home, a.home]);
  else if (skipped(a, 'home')) c.push([L.home, `${lines(3)}\n${L.fillNone}`]);
  const smYears = a.shortMarriage === 'custom' ? parseInt(a.shortMarriageYears, 10) : parseInt(a.shortMarriage, 10);
  const smBlank = a.shortMarriage === 'custom' && empty(a, 'shortMarriageYears'), smSkipped = skipped(a, 'shortMarriage');
  if (smYears > 0) c.push([L.shortMarriage[0], L.shortMarriage[1](smYears, pre)]);
  else if (smBlank) c.push([L.shortMarriage[0], L.shortMarriage[1]('______', pre)]);
  else if (smSkipped) c.push([L.shortMarriage[0], choose(L.shortNo, L.shortMarriage[1]('______', pre))]);
  c.push([L.debts[0], debt[a.debts] || choose(debt.own, debt.shared)]);
  const limitText = empty(a, 'supportDetails') ? '\n' + lines(2) : a.supportDetails;
  const supText = (k) => sup[k](S.name, limitText);
  const supAsk = !sup[a.support] && st.supportWaiver !== 'blocked'; // where a waiver isn't allowed there is nothing to choose
  c.push([L.support[0], sup[a.support] ? supText(a.support) : supAsk
    ? choose(supText('law'), supText('waive'), supText('limit')) + (st.supportWaiver === 'counsel' ? '\n' + L.counselPick : '')
    : supText('law')]);
  c.push([L.death[0], dth[a.death] || choose(dth.keep, dth.waive)]);
  c.push(L.children);
  if (a.extra) c.push([L.extra, a.extra]);
  else if (skipped(a, 'extra')) c.push([L.extra, `${lines(4)}\n${L.fillNone}`]);

  const g = [], maybe = [];
  if (a.premaritalProperty === 'separate') g.push(L.gives.separate); else if (!sep[a.premaritalProperty]) maybe.push(L.gives.separate);
  if (a.maritalIncome === 'separate') g.push(L.gives.income); else if (!inc[a.maritalIncome]) maybe.push(L.gives.income);
  if (a.appreciation === 'owner') g.push(L.gives.growth); else if (!grow[a.appreciation]) maybe.push(L.gives.growth);
  if (a.support === 'waive') g.push(L.gives.waive);
  if (a.support === 'limit') g.push(L.gives.limit);
  if (supAsk) maybe.push(L.gives.waive);
  if (a.death === 'waive') g.push(L.gives.death); else if (!dth[a.death]) maybe.push(L.gives.death);
  if (smYears > 0 || smBlank) g.push(L.gives.short); else if (smSkipped) maybe.push(L.gives.short);
  c.push([L.rights[0], (g.length || !maybe.length ? L.rights[1](S.name, g) + (maybe.length ? ' ' : '') : '') + (maybe.length ? L.rightsMaybe(maybe) : '')]);

  const needLawyer = !pre && st.postnupNeedsLawyers;
  const one = (k, n) => (a[k] ? L.advisedBy(n, a[k]) : skipped(a, k) ? L.advisedPick(n, needLawyer) : '');
  const counsel = [one('aLawyer', A), one('bLawyer', B)].filter(Boolean).join(skipped(a, 'aLawyer') || skipped(a, 'bLawyer') ? '\n' : ' ');
  c.push([L.advice[0], L.advice[1](/\[   \]/.test(counsel) ? `\n${counsel}\n` : counsel).replace(/\n /g, '\n')]);
  c.push([L.law[0], L.law[1](S.name, st.statute)]);
  c.push(L.severability);
  c.push([L.entire[0], L.entire[1](st.execution.notaryRequired)]);
  return c;
}

function instructions(a, st, lang = 'en', opts = {}) {
  const L = T[lang] || T.en, S = stateText(st, lang);
  const ex = st.execution;
  const post = a.agreementType === 'postnup';
  const notary = ex.notaryRequired || (post && st.postnupNotary);
  let wait;
  if (ex.waitingPeriodDays && ex.waitingRule === 'beforeWedding') wait = L.waitWedding(ex.waitingPeriodDays);
  else if (ex.waitingPeriodDays) wait = L.waitSigning(ex.waitingPeriodDays);
  else wait = post ? L.waitPost : L.waitPre;
  const steps = [
    blanks(a, st).length ? L.fillBlanks : null,
    L.read,
    wait,
    (post && st.postnupNeedsLawyers) ? L.postnupLawyers(S.name) : L.lawyer,
    notary ? L.notaryReq : L.notaryRec,
    notary ? null : L.notaryVault(!!opts.vault, opts.vaultPrice).replace(opts.noCode ? / using your vault code| usando su código de bóveda/ : '', ''),
    ex.witnessesRequired ? L.witnesses(ex.witnessesRequired) : null,
    L.initialPages,
    L.copies
  ].filter(Boolean);
  const filing = [
    st.filing.recordingRequired ? L.recordRule(S.name, S.filingText) : L.noFile(countyLabel(a.county, a.state, lang)),
    st.filing.recordingRequired ? null : L.recordSays(S.name, S.filingText),
    L.estate,
    L.languageNote
  ].filter(Boolean);
  return { steps, filing };
}

// Schedule A and B rows: [letter, name, income, assets, debts], with blank lines for what was skipped.
const schedules = (a, L) => [['A', 'a', nameA(a, L)], ['B', 'b', nameB(a, L)]].map(([lbl, k, name]) => [lbl, name,
  empty(a, k + 'Income') ? '$ ____________________' : money(a[k + 'Income']),
  a[k + 'Assets'] || lines(8),
  a[k + 'Debts'] || (skipped(a, k + 'Debts') ? `${lines(5)}\n${L.fillNone}` : L.none)]);

function generatePdf(a, st, { preview = false, lang = 'en', sigs = null, vault = false, vaultPrice = '', noCode = false } = {}) {
  // sigs (e-signed in the app): { a: {img, at}, b: {img, at}, device, hash }. img is a PNG data URL, at an ISO time.
  const L = T[lang] || T.en, S = stateText(st, lang);
  const doc = new PDFDocument({ size: 'LETTER', margins: { top: 72, bottom: 72, left: 72, right: 72 }, bufferPages: true, lang: lang === 'es' ? 'es-US' : 'en-US' });
  const pre = a.agreementType !== 'postnup';
  const A = nameA(a, L), B = nameB(a, L);
  const h = (t) => doc.moveDown(0.6).font('Times-Bold').fontSize(12).text(t).moveDown(0.2).font('Times-Roman').fontSize(11.5);

  doc.font('Times-Bold').fontSize(16).text(L.title(pre), { align: 'center' });
  doc.font('Times-Roman').fontSize(11).text(placeText(a, L, S, lang), { align: 'center' }).moveDown(1);
  doc.fontSize(11.5).text(L.opening(pre, withBlanks(a, L)), { align: empty(a, 'aName') || empty(a, 'bName') || empty(a, 'aAddress') || empty(a, 'bAddress') ? 'left' : 'justify' });

  buildClauses(a, st, lang).forEach(([t, body], i) => { h(`${i + 1}. ${t}`); doc.text(body, { align: /___/.test(body) ? 'left' : 'justify' }); });

  // Signatures
  doc.addPage();
  doc.font('Times-Bold').fontSize(13).text(L.signatures, { align: 'center' }).moveDown(1).font('Times-Roman').fontSize(11.5);
  doc.text(L.signIntro).moveDown(1.5);
  const when = (iso) => new Date(iso).toLocaleString(lang === 'es' ? 'es-US' : 'en-US', { dateStyle: 'long', timeStyle: 'short' });
  // A signature: the drawn image on the line when e-signed, otherwise a blank line to sign in ink.
  const sign = (n, sg) => {
    if (sg && sg.img) {
      doc.image(sg.img, doc.x, doc.y, { fit: [220, 55] }).moveDown(0.2);
      doc.y += 50;
      doc.text('_____________________________________').font('Times-Italic').fontSize(10).text(L.esignedOn(when(sg.at))).font('Times-Roman').fontSize(11.5);
    } else doc.text(L.sigLine);
    doc.text(n || L.printedName).moveDown(1.5);
  };
  sign(a.aName, sigs && sigs.a);
  sign(a.bName, sigs && sigs.b);
  for (let w = 0; w < (st.execution.witnessesRequired || 0); w++) doc.text(L.witness(w + 1)).moveDown(1);
  if (sigs) {
    doc.font('Times-Italic').fontSize(10).text(L.esignNoNotary).font('Times-Roman').fontSize(11.5);
  } else {
    h(L.notaryTitle);
    if (!(st.execution.notaryRequired || (a.agreementType === 'postnup' && st.postnupNotary))) doc.font('Times-Italic').fontSize(10).text(L.notaryOptional(S.name)).font('Times-Roman').fontSize(11.5).moveDown(0.5);
    for (const n of [a.aName, a.bName]) {
      doc.text(L.notaryPlace(S.name)).moveDown(0.3);
      doc.text(L.notaryText(n || '_'.repeat(30)), { align: 'justify' }).moveDown(0.5);
      doc.text(L.notarySign).moveDown(1.2);
    }
  }

  // Notice and waiver of counsel for any party without a lawyer, where the state calls for one
  if (st.noLawyerWaiverForm) {
    for (const [n, lawyer, k] of [[a.aName, a.aLawyer, 'aLawyer'], [a.bName, a.bLawyer, 'bLawyer']]) {
      if (lawyer) continue;
      doc.addPage();
      doc.font('Times-Bold').fontSize(13).text(L.waiverTitle, { align: 'center' }).moveDown(1).font('Times-Roman').fontSize(11.5);
      doc.font('Times-Bold').text(L.waiverImportant + (skipped(a, k) ? ' ' + L.waiverOnly : '')).font('Times-Roman').moveDown(0.4);
      doc.text(L.waiverText(n || '_'.repeat(30), S.name), { align: 'justify' }).moveDown(0.8);
      doc.text(L.waiverPrepared).moveDown(0.3);
      doc.text(L.waiverLang).moveDown(1.5);
      sign(n, sigs && (n === a.aName ? sigs.a : sigs.b));
    }
  }

  // Schedules
  for (const [lbl, name, inc, assets, debts] of schedules(a, L)) {
    doc.addPage();
    doc.font('Times-Bold').fontSize(13).text(L.schedule(lbl, name), { align: 'center' }).moveDown(1);
    h(L.yearly); doc.text(inc);
    h(L.assets); doc.text(assets);
    h(L.debtsH); doc.text(debts);
    doc.moveDown(2).text(`${L.initials}: ${a.aName ? a.aName.split(' ')[0] : A} ______   ${a.bName ? a.bName.split(' ')[0] : B} ______`);
  }

  // Instructions
  const ins = instructions(a, st, lang, { vault, vaultPrice, noCode });
  doc.addPage();
  doc.font('Helvetica-Bold').fontSize(14).text(L.howTo(S.name)).moveDown(0.3);
  doc.font('Helvetica').fontSize(9).fillColor('#666').text(L.keep).fillColor('black').moveDown(0.8);
  const warns = S.warnings.concat(a.agreementType === 'postnup' && S.postnupRules ? [L.postnupPrefix + S.postnupRules] : []);
  if (warns.length) {
    doc.font('Helvetica-Bold').fontSize(11).text(L.rulesToKnow(S.name)).font('Helvetica').fontSize(10.5);
    warns.forEach((w) => doc.text('•  ' + w, { indent: 6 }).moveDown(0.2));
    doc.moveDown(0.6);
  }
  doc.font('Helvetica-Bold').fontSize(11).text(L.checklist).font('Helvetica').fontSize(10.5);
  ins.steps.forEach((s, i) => doc.text(`${i + 1}.  ${s}`, { indent: 6 }).moveDown(0.2));
  doc.moveDown(0.6).font('Helvetica-Bold').fontSize(11).text(L.filingH).font('Helvetica').fontSize(10.5);
  ins.filing.forEach((s, i) => doc.text(`${i + 1}.  ${s}`, { indent: 6 }).moveDown(0.2));
  doc.moveDown(1).font('Helvetica-Oblique').fontSize(8.5).fillColor('#555').text(L.disclaimer(st.verified));

  // Footer + watermark on every page
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(i);
    const bottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.font('Helvetica').fontSize(8).fillColor('#888').text(L.page(i + 1, range.count), 72, doc.page.height - 45, { align: 'center', width: doc.page.width - 144 });
    doc.page.margins.bottom = bottom;
    if (preview) {
      doc.save().rotate(-35, { origin: [306, 396] }).font('Helvetica-Bold').fontSize(lang === 'es' ? 54 : 64).fillColor('#d33', 0.18)
        .text(L.preview, 0, 360, { align: 'center', width: 612 }).restore();
    }
    doc.fillColor('black', 1);
  }
  if (sigs) {
    doc.addPage();
    doc.font('Times-Bold').fontSize(13).text(L.auditTitle, { align: 'center' }).moveDown(1).font('Times-Roman').fontSize(11);
    doc.text(L.auditIntro, { align: 'justify' }).moveDown(0.8);
    for (const [n, sg] of [[a.aName, sigs.a], [a.bName, sigs.b]]) doc.text(L.auditParty(n, when(sg.at) + ' (' + sg.at + ')', L.auditHow)).moveDown(0.6);
    if (sigs.device) doc.text(L.auditDevice(sigs.device)).moveDown(0.6);
    if (sigs.hash) doc.text(L.auditHash(sigs.hash));
  }
  doc.end();
  return doc;
}

// The same agreement as a Word document (.doc: HTML that Word, Google Docs and Pages open and edit).
function agreementDoc(a, st, lang = 'en', opts = {}) {
  const L = T[lang] || T.en, S = stateText(st, lang), pre = a.agreementType !== 'postnup';
  const e = (x) => String(x == null ? '' : x).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])).replace(/\n/g, '<br>');
  const p = (x, st2) => `<p${st2 ? ` style="${st2}"` : ''}>${e(x)}</p>`;
  let h = `<html><head><meta charset="utf-8"><title>${e(L.title(pre))}</title><style>body{font-family:'Times New Roman',serif;font-size:12pt}h1,h2{text-align:center}p{text-align:justify}</style></head><body>`;
  h += `<h1>${e(L.title(pre))}</h1>` + p(placeText(a, L, S, lang), 'text-align:center') + p(L.opening(pre, withBlanks(a, L)));
  buildClauses(a, st, lang).forEach(([t, body], i) => { h += `<h3>${e(`${i + 1}. ${t}`)}</h3>` + p(body); });
  h += `<br style="page-break-before:always"><h2>${e(L.signatures)}</h2>` + p(L.signIntro);
  for (const n of [a.aName, a.bName]) h += '<br><br>' + p(L.sigLine) + p(n || L.printedName);
  for (let w = 0; w < (st.execution.witnessesRequired || 0); w++) h += '<br>' + p(L.witness(w + 1));
  h += `<h3>${e(L.notaryTitle)}</h3>`;
  for (const n of [a.aName, a.bName]) h += p(L.notaryPlace(S.name)) + p(L.notaryText(n || '_'.repeat(30))) + p(L.notarySign) + '<br>';
  for (const [lbl, name, inc, assets, debts] of schedules(a, L)) {
    h += `<br style="page-break-before:always"><h2>${e(L.schedule(lbl, name))}</h2><h3>${e(L.yearly)}</h3>` + p(inc) + `<h3>${e(L.assets)}</h3>` + p(assets) + `<h3>${e(L.debtsH)}</h3>` + p(debts);
  }
  const ins = instructions(a, st, lang, opts);
  h += `<br style="page-break-before:always"><h2>${e(L.howTo(S.name))}</h2><ol>${ins.steps.concat(ins.filing).map((x) => `<li>${e(x)}</li>`).join('')}</ol>` + p(L.disclaimer(st.verified), 'font-size:9pt;color:#555');
  return new Blob(['\ufeff' + h + '</body></html>'], { type: 'application/msword' });
}

// Browser helper: resolves to a PDF Blob.
function pdfBlob(a, st, opts) {
  return new Promise((resolve, reject) => {
    const doc = generatePdf(a, st, opts), parts = [];
    doc.on('data', (c) => parts.push(c));
    doc.on('end', () => resolve(new Blob(parts, { type: 'application/pdf' })));
    doc.on('error', reject);
  });
}

if (typeof module !== 'undefined') module.exports = { generatePdf, buildClauses, instructions, blanks };
else window.PrenupPdf = { generatePdf, pdfBlob, instructions, agreementDoc, blanks };

})();