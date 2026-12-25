import { describe, expect, it } from 'vitest';
import { formatNotificationText, formatNotificationTitle } from '../notificationFormatter';

describe('notificationFormatter — legacy Hindi & English multi-language formatting', () => {
  it('converts legacy saved Hindi Cash Received notification into clean English, Arabic, Nepali, and Hindi', () => {
    const legacy =
      'Supervisor INFAD ने MAGIC PHONE-SAHANIYA 1 का QAR 1180.00 कैश रिसीव किया (SRV-2026-0001)। ब्रांच क्लोज़िंग के बाद वाउचर बनाया जाएगा।';

    expect(formatNotificationText(legacy, 'en')).toBe(
      'Supervisor INFAD received QAR 1180.00 cash of MAGIC PHONE-SAHANIYA 1 (SRV-2026-0001). The voucher will be generated after branch closing.',
    );
    expect(formatNotificationText(legacy, 'ar')).toContain('QAR 1180.00');
    expect(formatNotificationText(legacy, 'ne')).toContain('SRV-2026-0001');
    expect(formatNotificationText(legacy, 'hi')).toContain('कैश रिसीव किया');
  });

  it('converts legacy saved Hindi Handover, Driver Collect, and Auto Voucher notifications into English', () => {
    const handover =
      'Driver HAMSA ने MAGIC PHONE-SAHANIYA 1 का QAR 1180.00 Cash Handover के लिए भेजा है। कृपया गिनती करके Confirm करें।';
    expect(formatNotificationText(handover, 'en')).toBe(
      'Driver HAMSA submitted QAR 1180.00 of MAGIC PHONE-SAHANIYA 1 for cash handover. Please count and confirm.',
    );

    const collected =
      'Driver HAMSA ने MAGIC PHONE-SAHANIYA 1 से QAR 1180.00 Cash Collect किया। पूरा कैश प्राप्त हो गया।';
    expect(formatNotificationText(collected, 'en')).toBe(
      'Driver HAMSA collected QAR 1180.00 cash from MAGIC PHONE-SAHANIYA 1. Full cash received.',
    );

    const voucher =
      'Supervisor INFAD ने MAGIC PHONE-SAHANIYA 1 का QAR 100.00 कैश प्राप्त कर लिया है। Automatic Cash Voucher #CV-2026-0001 बन गया है।';
    expect(formatNotificationText(voucher, 'en')).toBe(
      'Supervisor INFAD received QAR 100.00 cash of MAGIC PHONE-SAHANIYA 1. Automatic Cash Voucher #CV-2026-0001 has been generated.',
    );
  });

  it('localizes notification titles across English, Hindi, Arabic, and Nepali', () => {
    expect(formatNotificationTitle('Cash Received: MAGIC PHONE-SAHANIYA 1 (SRV-2026-0001)', 'en')).toBe(
      'Cash Received: MAGIC PHONE-SAHANIYA 1 (SRV-2026-0001)',
    );
    expect(formatNotificationTitle('Cash Received: MAGIC PHONE-SAHANIYA 1 (SRV-2026-0001)', 'hi')).toBe(
      'कैश प्राप्त: MAGIC PHONE-SAHANIYA 1 (SRV-2026-0001)',
    );
    expect(formatNotificationTitle('Cash Confirmed & Voucher #CV-2026-0001 Issued', 'ar')).toBe(
      'تم تأكيد النقد وإصدار السند #CV-2026-0001',
    );
    expect(formatNotificationTitle('Cash Closing Approved (MAGIC PHONE-SAHANIYA 1)', 'ne')).toBe(
      'नगद क्लोजिङ स्वीकृत (MAGIC PHONE-SAHANIYA 1)',
    );
  });

  it('converts legacy Hindi Daily Cash Closing activity log description to English', () => {
    const legacyActivity =
      'BLUE MAX Branch का Daily Cash Closing पूरा हो गया है। Amount: QAR 450.00 (Salesman: USMAN)।';
    expect(formatNotificationText(legacyActivity, 'en')).toBe(
      'BLUE MAX Branch Daily Cash Closing completed. Amount: QAR 450.00 (Salesman: USMAN).',
    );
  });
});
