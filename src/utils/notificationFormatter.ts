import { Language } from '../types/erp';

/**
 * Formats stored ERP notifications & portal activity logs into the user's active UI language
 * (English, Hindi, Arabic, Nepali).
 *
 * Handles BOTH:
 * - Previously saved legacy Hindi messages already in Firestore / local storage
 * - Current English notification messages
 *
 * Never mutates stored records; returns clean localized display text with safe fallback.
 */

export function formatNotificationTitle(rawTitle: string | undefined | null, lang: Language): string {
  const title = String(rawTitle || '').trim();
  if (!title) return '';

  // 1. Cash Received: <branch> (<ref>)
  let m = title.match(/^Cash Received:\s*(.+?)\s*\(([^)]+)\)\s*$/i);
  if (m) {
    const [, branch, ref] = m;
    if (lang === 'hi') return `कैश प्राप्त: ${branch} (${ref})`;
    if (lang === 'ar') return `تم استلام النقد: ${branch} (${ref})`;
    if (lang === 'ne') return `नगद प्राप्त: ${branch} (${ref})`;
    return `Cash Received: ${branch} (${ref})`;
  }

  // 2. Cash Handover Pending Confirmation: <branch>
  m = title.match(/^Cash Handover Pending Confirmation:\s*(.+)$/i);
  if (m) {
    const [, branch] = m;
    if (lang === 'hi') return `कैश हैंडओवर पुष्टि लंबित: ${branch}`;
    if (lang === 'ar') return `تسليم النقد بانتظار التأكيد: ${branch}`;
    if (lang === 'ne') return `नगद हस्तान्तरण पुष्टि बाँकी: ${branch}`;
    return `Cash Handover Pending Confirmation: ${branch}`;
  }

  // 3. Driver Collected Cash: <branch> (<ref>)
  m = title.match(/^Driver Collected Cash:\s*(.+?)\s*\(([^)]+)\)\s*$/i);
  if (m) {
    const [, branch, ref] = m;
    if (lang === 'hi') return `ड्राइवर ने कैश कलेक्ट किया: ${branch} (${ref})`;
    if (lang === 'ar') return `حصّل السائق النقد: ${branch} (${ref})`;
    if (lang === 'ne') return `ड्राइभरले नगद संकलन गर्यो: ${branch} (${ref})`;
    return `Driver Collected Cash: ${branch} (${ref})`;
  }

  // 4. Cash Confirmed & Voucher #<vno> Issued
  m = title.match(/^Cash Confirmed & Voucher #([^\s]+)\s+Issued$/i);
  if (m) {
    const [, vno] = m;
    if (lang === 'hi') return `कैश कन्फर्म व वाउचर #${vno} जारी`;
    if (lang === 'ar') return `تم تأكيد النقد وإصدار السند #${vno}`;
    if (lang === 'ne') return `नगद पुष्टि र भौचर #${vno} जारी`;
    return `Cash Confirmed & Voucher #${vno} Issued`;
  }

  // 5. Branch Cash Voucher #<vno> Created (<branch>)
  m = title.match(/^Branch Cash Voucher #([^\s]+)\s+Created\s*\(([^)]+)\)\s*$/i);
  if (m) {
    const [, vno, branch] = m;
    if (lang === 'hi') return `ब्रांच कैश वाउचर #${vno} बना (${branch})`;
    if (lang === 'ar') return `تم إنشاء سند نقد الفرع #${vno} (${branch})`;
    if (lang === 'ne') return `शाखा नगद भौचर #${vno} बन्यो (${branch})`;
    return `Branch Cash Voucher #${vno} Created (${branch})`;
  }

  // 6. Cash Closing Approved (<branch>)
  m = title.match(/^Cash Closing Approved\s*\(([^)]+)\)\s*$/i);
  if (m) {
    const [, branch] = m;
    if (lang === 'hi') return `कैश क्लोज़िंग स्वीकृत (${branch})`;
    if (lang === 'ar') return `تمت الموافقة على إغلاق الصندوق (${branch})`;
    if (lang === 'ne') return `नगद क्लोजिङ स्वीकृत (${branch})`;
    return `Cash Closing Approved (${branch})`;
  }

  // 7. Daily Cash Closing Ready: <branch> (<ref>)
  m = title.match(/^Daily Cash Closing Ready:\s*(.+?)\s*\(([^)]+)\)\s*$/i);
  if (m) {
    const [, branch, ref] = m;
    if (lang === 'hi') return `दैनिक कैश क्लोज़िंग तैयार: ${branch} (${ref})`;
    if (lang === 'ar') return `إغلاق النقد اليومي جاهز: ${branch} (${ref})`;
    if (lang === 'ne') return `दैनिक नगद क्लोजिङ तयार: ${branch} (${ref})`;
    return `Daily Cash Closing Ready: ${branch} (${ref})`;
  }

  // 8. Closing Approval Required: <branch> (<date>)
  m = title.match(/^Closing Approval Required:\s*(.+?)\s*\(([^)]+)\)\s*$/i);
  if (m) {
    const [, branch, date] = m;
    if (lang === 'hi') return `क्लोज़िंग स्वीकृति आवश्यक: ${branch} (${date})`;
    if (lang === 'ar') return `مطلوب الموافقة على الإغلاق: ${branch} (${date})`;
    if (lang === 'ne') return `क्लोजिङ स्वीकृति आवश्यक: ${branch} (${date})`;
    return `Closing Approval Required: ${branch} (${date})`;
  }

  // 9. Daily Cash Closed: <branch> (<date>)
  m = title.match(/^Daily Cash Closed:\s*(.+?)\s*\(([^)]+)\)\s*$/i);
  if (m) {
    const [, branch, date] = m;
    if (lang === 'hi') return `दैनिक कैश बंद: ${branch} (${date})`;
    if (lang === 'ar') return `تم إغلاق الصندوق اليومي: ${branch} (${date})`;
    if (lang === 'ne') return `दैनिक नगद बन्द: ${branch} (${date})`;
    return `Daily Cash Closed: ${branch} (${date})`;
  }

  // 10. Closing Rejected: <branch> (<date>)
  m = title.match(/^Closing Rejected:\s*(.+?)\s*\(([^)]+)\)\s*$/i);
  if (m) {
    const [, branch, date] = m;
    if (lang === 'hi') return `क्लोज़िंग अस्वीकृत: ${branch} (${date})`;
    if (lang === 'ar') return `تم رفض الإغلاق: ${branch} (${date})`;
    if (lang === 'ne') return `क्लोजिङ अस्वीकृत: ${branch} (${date})`;
    return `Closing Rejected: ${branch} (${date})`;
  }

  // 11. New Cash Collection Pending: <branch>
  m = title.match(/^New Cash Collection Pending:\s*(.+)$/i);
  if (m) {
    const [, branch] = m;
    if (lang === 'hi') return `नया कैश कलेक्शन लंबित: ${branch}`;
    if (lang === 'ar') return `تحصيل نقدي جديد معلق: ${branch}`;
    if (lang === 'ne') return `नयाँ नगद संकलन बाँकी: ${branch}`;
    return `New Cash Collection Pending: ${branch}`;
  }

  // 12. Store Payment Recorded (<ref>)
  m = title.match(/^Store Payment Recorded\s*\(([^)]+)\)\s*$/i);
  if (m) {
    const [, ref] = m;
    if (lang === 'hi') return `स्टोर भुगतान दर्ज (${ref})`;
    if (lang === 'ar') return `تم تسجيل دفعة المتجر (${ref})`;
    if (lang === 'ne') return `स्टोर भुक्तानी दर्ता (${ref})`;
    return `Store Payment Recorded (${ref})`;
  }

  // 13. Store Purchase Added: <inv>
  m = title.match(/^Store Purchase Added:\s*(.+)$/i);
  if (m) {
    const [, inv] = m;
    if (lang === 'hi') return `स्टोर खरीद जोड़ी गई: ${inv}`;
    if (lang === 'ar') return `تمت إضافة مشتريات المتجر: ${inv}`;
    if (lang === 'ne') return `स्टोर खरिद थपियो: ${inv}`;
    return `Store Purchase Added: ${inv}`;
  }

  // 14. Driver Collection Approved / Challan Approved
  m = title.match(/^(Driver Collection Approved|Challan Approved):\s*(.+)$/i);
  if (m) {
    const [, , ref] = m;
    if (lang === 'hi') return `ड्राइवर कलेक्शन स्वीकृत: ${ref}`;
    if (lang === 'ar') return `تم اعتماد تحصيل السائق: ${ref}`;
    if (lang === 'ne') return `ड्राइभर संकलन स्वीकृत: ${ref}`;
    return title;
  }

  return title;
}

export function formatNotificationText(rawMessage: string | undefined | null, lang: Language): string {
  const msg = String(rawMessage || '').trim();
  if (!msg) return '';

  // 1. Supervisor Cash Received (no voucher yet) — Legacy Hindi OR English
  let m =
    msg.match(/^Supervisor\s+(.+?)\s+ने\s+(.+?)\s+का\s+QAR\s+([\d.,]+)\s+कैश\s+रिसीव\s+किया\s*\(([^)]+)\)[।.]?\s*(.*)$/i) ||
    msg.match(/^Supervisor\s+(.+?)\s+received\s+QAR\s+([\d.,]+)\s+cash\s+of\s+(.+?)\s*\(([^)]+)\)\.\s*(.*)$/i);
  if (m) {
    const isLegacyHindi = msg.includes('ने');
    const supervisor = m[1].trim();
    const branch = (isLegacyHindi ? m[2] : m[3]).trim();
    const amount = (isLegacyHindi ? m[3] : m[2]).trim();
    const ref = m[4].trim();
    if (lang === 'hi') {
      return `सुपरवाइजर ${supervisor} ने ${branch} का QAR ${amount} कैश रिसीव किया (${ref})। ब्रांच क्लोज़िंग के बाद वाउचर बनाया जाएगा।`;
    }
    if (lang === 'ar') {
      return `استلم المشرف ${supervisor} مبلغ QAR ${amount} نقداً من ${branch} (${ref}). سيتم إنشاء السند بعد إغلاق الفرع.`;
    }
    if (lang === 'ne') {
      return `सुपरभाइजर ${supervisor} ले ${branch} को QAR ${amount} नगद प्राप्त गर्नुभयो (${ref})। शाखा क्लोजिङ पछि भौचर बन्नेछ।`;
    }
    return `Supervisor ${supervisor} received QAR ${amount} cash of ${branch} (${ref}). The voucher will be generated after branch closing.`;
  }

  // 2. Supervisor Confirmed Cash & Automatic Cash Voucher Issued — Legacy Hindi OR English
  m =
    msg.match(/^Supervisor\s+(.+?)\s+ने\s+(.+?)\s+का\s+QAR\s+([\d.,]+)\s+कैश\s+प्राप्त\s+कर\s+लिया\s+है[।.]?\s*Automatic\s+Cash\s+Voucher\s+#([^\s]+)\s+बन\s+गया\s+है[।.]?$/i) ||
    msg.match(/^Supervisor\s+(.+?)\s+received\s+QAR\s+([\d.,]+)\s+cash\s+of\s+(.+?)\.\s*Automatic\s+Cash\s+Voucher\s+#([^\s]+)\s+has\s+been\s+generated\.?$/i);
  if (m) {
    const isLegacyHindi = msg.includes('ने');
    const supervisor = m[1].trim();
    const branch = (isLegacyHindi ? m[2] : m[3]).trim();
    const amount = (isLegacyHindi ? m[3] : m[2]).trim();
    const vno = m[4].trim();
    if (lang === 'hi') {
      return `सुपरवाइजर ${supervisor} ने ${branch} का QAR ${amount} कैश प्राप्त कर लिया है। ऑटोमैटिक कैश वाउचर #${vno} बन गया है।`;
    }
    if (lang === 'ar') {
      return `استلم المشرف ${supervisor} مبلغ QAR ${amount} نقداً من ${branch}. تم إنشاء سند النقد التلقائي #${vno}.`;
    }
    if (lang === 'ne') {
      return `सुपरभाइजर ${supervisor} ले ${branch} को QAR ${amount} नगद प्राप्त गर्नुभयो। स्वचालित नगद भौचर #${vno} जारी भयो।`;
    }
    return `Supervisor ${supervisor} received QAR ${amount} cash of ${branch}. Automatic Cash Voucher #${vno} has been generated.`;
  }

  // 3. Driver Submitted Cash Handover — Legacy Hindi OR English
  m =
    msg.match(/^Driver\s+(.+?)\s+ने\s+(.+?)\s+का\s+QAR\s+([\d.,]+)\s+Cash\s+Handover\s+के\s+लिए\s+भेजा\s+है[।.]?\s*(.*)$/i) ||
    msg.match(/^Driver\s+(.+?)\s+submitted\s+QAR\s+([\d.,]+)\s+of\s+(.+?)\s+for\s+cash\s+handover\.\s*(.*)$/i);
  if (m) {
    const isLegacyHindi = msg.includes('ने');
    const driver = m[1].trim();
    const branch = (isLegacyHindi ? m[2] : m[3]).trim();
    const amount = (isLegacyHindi ? m[3] : m[2]).trim();
    if (lang === 'hi') {
      return `ड्राइवर ${driver} ने ${branch} का QAR ${amount} कैश हैंडओवर के लिए भेजा है। कृपया गिनती करके कन्फर्म करें।`;
    }
    if (lang === 'ar') {
      return `سلّم السائق ${driver} مبلغ QAR ${amount} من ${branch} للتسليم النقدي. يرجى العد والتأكيد.`;
    }
    if (lang === 'ne') {
      return `ड्राइभर ${driver} ले ${branch} को QAR ${amount} नगद हस्तान्तरणको लागि पठाएका छन्। कृपया गनेर पुष्टि गर्नुहोस्।`;
    }
    return `Driver ${driver} submitted QAR ${amount} of ${branch} for cash handover. Please count and confirm.`;
  }

  // 4. Driver Collected Cash (Full or Partial) — Legacy Hindi OR English
  m =
    msg.match(/^Driver\s+(.+?)\s+ने\s+(.+?)\s+से\s+QAR\s+([\d.,]+)\s+Cash\s+Collect\s+किया[।.]?\s*(.*)$/i) ||
    msg.match(/^Driver\s+(.+?)\s+collected\s+QAR\s+([\d.,]+)\s+cash\s+from\s+(.+?)\.\s*(.*)$/i);
  if (m) {
    const isLegacyHindi = msg.includes('ने');
    const driver = m[1].trim();
    const branch = (isLegacyHindi ? m[2] : m[3]).trim();
    const amount = (isLegacyHindi ? m[3] : m[2]).trim();
    const tail = (m[4] || '').trim();
    const remMatch = tail.match(/QAR\s+([\d.,]+)/i);
    const rem = remMatch ? remMatch[1] : null;
    if (lang === 'hi') {
      return rem
        ? `ड्राइवर ${driver} ने ${branch} से QAR ${amount} कैश कलेक्ट किया। शेष बकाया: QAR ${rem}।`
        : `ड्राइवर ${driver} ने ${branch} से QAR ${amount} कैश कलेक्ट किया। पूरा कैश प्राप्त हो गया।`;
    }
    if (lang === 'ar') {
      return rem
        ? `حصّل السائق ${driver} مبلغ QAR ${amount} نقداً من ${branch}. المتبقي: QAR ${rem}.`
        : `حصّل السائق ${driver} مبلغ QAR ${amount} نقداً من ${branch}. تم استلام المبلغ بالكامل.`;
    }
    if (lang === 'ne') {
      return rem
        ? `ड्राइभर ${driver} ले ${branch} बाट QAR ${amount} नगद संकलन गरे। बाँकी रकम: QAR ${rem}।`
        : `ड्राइभर ${driver} ले ${branch} बाट QAR ${amount} नगद संकलन गरे। पूरा नगद प्राप्त भयो।`;
    }
    return rem
      ? `Driver ${driver} collected QAR ${amount} cash from ${branch}. Remaining due: QAR ${rem}.`
      : `Driver ${driver} collected QAR ${amount} cash from ${branch}. Full cash received.`;
  }

  // 5. Daily Cash Closing Ready (Driver Collection) — Legacy Hindi OR English
  m =
    msg.match(/^(.+?)\s+Branch\s+का\s+Daily\s+Cash\s+Closing\s+पूरा\s+हो\s+गया\s+है[।.]?\s*कृपया\s+QAR\s+([\d.,]+)\s+कैश\s+कलेक्ट\s+करें[।.]?\s*(.*)$/i) ||
    msg.match(/^(.+?)\s+Branch\s+Daily\s+Cash\s+Closing\s+is\s+complete\.\s*Please\s+collect\s+QAR\s+([\d.,]+)\s+cash\.\s*(.*)$/i);
  if (m) {
    const branch = m[1].trim();
    const amount = m[2].trim();
    const extra = (m[3] || '').trim();
    if (lang === 'hi') {
      return `${branch} ब्रांच की दैनिक कैश क्लोज़िंग पूरी हो गई है। कृपया QAR ${amount} कैश कलेक्ट करें।${extra ? ` ${extra}` : ''}`;
    }
    if (lang === 'ar') {
      return `اكتمل الإغلاق النقدي اليومي لفرع ${branch}. يرجى تحصيل QAR ${amount} نقداً.${extra ? ` ${extra}` : ''}`;
    }
    if (lang === 'ne') {
      return `${branch} शाखाको दैनिक नगद क्लोजिङ पूरा भयो। कृपया QAR ${amount} नगद संकलन गर्नुहोस्।${extra ? ` ${extra}` : ''}`;
    }
    return `${branch} Branch Daily Cash Closing is complete. Please collect QAR ${amount} cash.${extra ? ` ${extra}` : ''}`;
  }

  // 6. Legacy Hindi Activity Log: "<BRANCH> Branch का Daily Cash Closing पूरा हो गया है। Amount: QAR <AMT> (Salesman: <OP>)।"
  m =
    msg.match(/^(.+?)\s+Branch\s+का\s+Daily\s+Cash\s+Closing\s+पूरा\s+हो\s+गया\s+है[।.]?\s*Amount:\s*QAR\s+([\d.,]+)\s*\(Salesman:\s*([^)]+)\)[।.]?$/i) ||
    msg.match(/^(.+?)\s+Branch\s+Daily\s+Cash\s+Closing\s+completed\.\s*Amount:\s*QAR\s+([\d.,]+)\s*\(Salesman:\s*([^)]+)\)\.?$/i);
  if (m) {
    const [, branch, amount, operator] = m;
    if (lang === 'hi') {
      return `${branch} ब्रांच की दैनिक कैश क्लोज़िंग पूरी हुई। राशि: QAR ${amount} (सेल्समैन: ${operator})।`;
    }
    if (lang === 'ar') {
      return `اكتمل الإغلاق النقدي اليومي لفرع ${branch}. المبلغ: QAR ${amount} (البائع: ${operator}).`;
    }
    if (lang === 'ne') {
      return `${branch} शाखाको दैनिक नगद क्लोजिङ पूरा भयो। रकम: QAR ${amount} (सेल्सम्यान: ${operator})।`;
    }
    return `${branch} Branch Daily Cash Closing completed. Amount: QAR ${amount} (Salesman: ${operator}).`;
  }

  // 7. Cash Closing Approved: "<DATE> closing (QAR <AMT>) approved by <OWNER> (<ROLE>)." or without amount
  m = msg.match(/^(\d{4}-\d{2}-\d{2})\s+closing\s*(?:\(QAR\s+([\d.,]+)\)\s*)?approved\s+by\s+(.+?)\s*\(([^)]+)\)\.?$/i);
  if (m) {
    const [, date, amount, owner, role] = m;
    if (lang === 'hi') {
      return amount
        ? `${date} की क्लोज़िंग (QAR ${amount}) को ${owner} (${role}) द्वारा स्वीकृत किया गया।`
        : `${date} की क्लोज़िंग को ${owner} (${role}) द्वारा स्वीकृत किया गया।`;
    }
    if (lang === 'ar') {
      return amount
        ? `تمت الموافقة على إغلاق ${date} (QAR ${amount}) بواسطة ${owner} (${role}).`
        : `تمت الموافقة على إغلاق ${date} بواسطة ${owner} (${role}).`;
    }
    if (lang === 'ne') {
      return amount
        ? `${date} को क्लोजिङ (QAR ${amount}) ${owner} (${role}) द्वारा स्वीकृत गरियो।`
        : `${date} को क्लोजिङ ${owner} (${role}) द्वारा स्वीकृत गरियो।`;
    }
    return amount
      ? `${date} closing (QAR ${amount}) approved by ${owner} (${role}).`
      : `${date} closing approved by ${owner} (${role}).`;
  }

  // 8. Branch Cash Voucher Created: "<BRANCH> closed <N> cash entries; voucher #<VNO> created for total QAR <AMT>."
  m = msg.match(/^(.+?)\s+closed\s+(\d+)\s+cash\s+entries;\s+voucher\s+#([^\s]+)\s+created\s+for\s+total\s+QAR\s+([\d.,]+)\.?$/i);
  if (m) {
    const [, branch, count, vno, amount] = m;
    if (lang === 'hi') {
      return `${branch} की ${count} कैश एंट्री क्लोज़ हुईं; कुल QAR ${amount} का वाउचर #${vno} बनाया गया।`;
    }
    if (lang === 'ar') {
      return `أغلق فرع ${branch} عدد ${count} قيود نقدية؛ وتم إنشاء السند #${vno} بإجمالي QAR ${amount}.`;
    }
    if (lang === 'ne') {
      return `${branch} को ${count} नगद प्रविष्टि बन्द भयो; कुल QAR ${amount} को भौचर #${vno} सिर्जना भयो।`;
    }
    return `${branch} closed ${count} cash entries; voucher #${vno} created for total QAR ${amount}.`;
  }

  // 9. New Cash Collection Pending: "<BRANCH> Branch: cash collection of QAR <AMT> (<REF>) has been recorded."
  m = msg.match(/^(.+?)\s+Branch:\s+cash\s+collection\s+of\s+QAR\s+([\d.,]+)\s*\(([^)]+)\)\s+has\s+been\s+recorded\.?$/i);
  if (m) {
    const [, branch, amount, ref] = m;
    if (lang === 'hi') {
      return `${branch} ब्रांच: QAR ${amount} (${ref}) का कैश कलेक्शन दर्ज किया गया है।`;
    }
    if (lang === 'ar') {
      return `فرع ${branch}: تم تسجيل تحصيل نقدي بمبلغ QAR ${amount} (${ref}).`;
    }
    if (lang === 'ne') {
      return `${branch} शाखा: QAR ${amount} (${ref}) को नगद संकलन दर्ता गरिएको छ।`;
    }
    return `${branch} Branch: cash collection of QAR ${amount} (${ref}) has been recorded.`;
  }

  // 10. Store Payment Recorded
  m = msg.match(/^(.+?)\s+Store\s+Payment\s+of\s+QAR\s+([\d.,]+)\s*\(([^)]+)\)\s+recorded\s+by\s+(.+?)\.?$/i);
  if (m) {
    const [, store, amount, method, actor] = m;
    if (lang === 'hi') {
      return `${store} स्टोर का QAR ${amount} (${method}) भुगतान ${actor} द्वारा दर्ज किया गया।`;
    }
    if (lang === 'ar') {
      return `تم تسجيل دفعة متجر ${store} بمبلغ QAR ${amount} (${method}) بواسطة ${actor}.`;
    }
    if (lang === 'ne') {
      return `${store} स्टोरको QAR ${amount} (${method}) भुक्तानी ${actor} द्वारा दर्ता गरियो।`;
    }
    return `${store} Store Payment of QAR ${amount} (${method}) recorded by ${actor}.`;
  }

  // 11. Store Purchase Added
  m = msg.match(/^(.+?)\s+Purchase\s+Bill\s+#([^\s]+)\s*\(QAR\s+([\d.,]+)\)\s+recorded\.?$/i);
  if (m) {
    const [, store, inv, amount] = m;
    if (lang === 'hi') {
      return `${store} का खरीद बिल #${inv} (QAR ${amount}) दर्ज किया गया।`;
    }
    if (lang === 'ar') {
      return `تم تسجيل فاتورة مشتريات ${store} رقم #${inv} (QAR ${amount}).`;
    }
    if (lang === 'ne') {
      return `${store} को खरिद बिल #${inv} (QAR ${amount}) दर्ता गरियो।`;
    }
    return `${store} Purchase Bill #${inv} (QAR ${amount}) recorded.`;
  }

  return msg;
}
