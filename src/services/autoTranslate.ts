/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { Language, PrintingLanguage } from '../types/erp';

interface MultiLangEntry {
  ar: string;
  ne: string;
  hi: string;
}

const MULTI_DICTIONARY: Record<string, MultiLangEntry> = {
  // General & Billing
  'cash sale': { ar: 'بيع نقدي', ne: 'नगद बिक्री', hi: 'नकद बिक्री' },
  'walk in': { ar: 'عميل نقدي', ne: 'नगद ग्राहक', hi: 'नकद ग्राहक' },
  'walk-in customer': { ar: 'عميل نقدي', ne: 'नगद ग्राहक', hi: 'नकद ग्राहक' },
  'cash customer': { ar: 'عميل نقدي', ne: 'नगद ग्राहक', hi: 'नकद ग्राहक' },
  'customer': { ar: 'العميل', ne: 'ग्राहक', hi: 'ग्राहक' },
  'supplier': { ar: 'المورد', ne: 'आपूर्तिकर्ता', hi: 'आपूर्तिकर्ता' },
  'invoice': { ar: 'فاتورة', ne: 'बिल / बीजक', hi: 'बिल / चालान' },
  'vat invoice': { ar: 'فاتورة ضريبية', ne: 'भ्याट बिल', hi: 'वैट चालान' },
  'purchase': { ar: 'مشتريات', ne: 'खरिद', hi: 'खरीद' },
  'sale': { ar: 'مبيعات', ne: 'बिक्री', hi: 'बिक्री' },
  'return': { ar: 'مرتجع', ne: 'फिर्ता', hi: 'वापसी' },
  'refund': { ar: 'استرداد', ne: 'फिर्ता रकम', hi: 'रिफंड' },
  'warranty': { ar: 'ضمان', ne: 'वारेन्टी', hi: 'वारंटी' },
  'cash': { ar: 'نقداً', ne: 'नगद', hi: 'नकद' },
  'card': { ar: 'بطاقة', ne: 'कार्ड', hi: 'कार्ड' },
  'bank transfer': { ar: 'تحويل بنكي', ne: 'बैंक ट्रान्सफर', hi: 'बैंक ट्रांसफर' },
  'credit': { ar: 'آجل', ne: 'उधारो', hi: 'उधार' },
  'paid': { ar: 'المدفوع', ne: 'तिरेको रकम', hi: 'भुगतान किया गया' },
  'balance': { ar: 'الرصيد المتبقي', ne: 'बाँकी रकम', hi: 'शेष राशि' },
  'discount': { ar: 'الخصم', ne: 'छुट', hi: 'छूट' },
  'total': { ar: 'الإجمالي', ne: 'जम्मा', hi: 'कुल' },

  // Categories & Items
  'mobile': { ar: 'جوال', ne: 'मोबाइल', hi: 'मोबाइल' },
  'mobile phone': { ar: 'هاتف محمول', ne: 'मोबाइल फोन', hi: 'मोबाइल फोन' },
  'phone': { ar: 'هاتف', ne: 'फोन', hi: 'फोन' },
  'smartphone': { ar: 'هاتف ذكي', ne: 'स्मार्टफोन', hi: 'स्मार्टफोन' },
  'watch': { ar: 'ساعة', ne: 'घडी', hi: 'घड़ी' },
  'smart watch': { ar: 'ساعة ذكية', ne: 'स्मार्ट घडी', hi: 'स्मार्ट घड़ी' },
  'smartwatch': { ar: 'ساعة ذكية', ne: 'स्मार्ट घडी', hi: 'स्मार्ट घड़ी' },
  'repair': { ar: 'صيانة', ne: 'मर्मत', hi: 'मरम्मत' },
  'service': { ar: 'خدمة', ne: 'सेवा', hi: 'सर्विस' },
  'charger': { ar: 'شاحن', ne: 'चार्जर', hi: 'चार्जर' },
  'adapter': { ar: 'محول شحن', ne: 'एडाप्टर', hi: 'एडाप्टर' },
  'cable': { ar: 'كيبل', ne: 'केबल', hi: 'केबल' },
  'case': { ar: 'حافظة', ne: 'कभर', hi: 'कवर' },
  'cover': { ar: 'غطاء', ne: 'कभर', hi: 'कवर' },
  'glass': { ar: 'زجاج حماية', ne: 'टेम्पर्ड ग्लास', hi: 'टेम्पर्ड ग्लास' },
  'screen protector': { ar: 'حماية شاشة', ne: 'स्क्रिन प्रोटेक्टर', hi: 'स्क्रीन गार्ड' },
  'power bank': { ar: 'باور بانك', ne: 'पावर बैंक', hi: 'पावर बैंक' },
  'earphones': { ar: 'سماعات أذن', ne: 'इयरफोन', hi: 'इयरफोन' },
  'earbuds': { ar: 'سماعات لاسلكية', ne: 'इयरबड्स', hi: 'इयरबड्स' },
  'headphones': { ar: 'سماعات رأس', ne: 'हेडफोन', hi: 'हेडफोन' },
  'screen': { ar: 'شاشة', ne: 'स्क्रिन', hi: 'स्क्रीन' },
  'display': { ar: 'شاشة عرض', ne: 'डिस्प्ले', hi: 'डिस्प्ले' },
  'lcd': { ar: 'شاشة LCD', ne: 'एलसीडी डिस्प्ले', hi: 'एलसीडी डिस्प्ले' },
  'battery': { ar: 'بطارية', ne: 'ब्याट्री', hi: 'बैटरी' },
  'broken screen': { ar: 'شاشة مكسورة', ne: 'फुटेको स्क्रिन', hi: 'टूटी स्क्रीन' },
  'battery replacement': { ar: 'استبدال البطارية', ne: 'ब्याट्री परिवर्तन', hi: 'बैटरी बदलाव' },
  'charging port': { ar: 'منفذ شحن', ne: 'चार्जिङ पोर्ट', hi: 'चार्जिंग पोर्ट' },
  'speaker': { ar: 'سماعة', ne: 'स्पिकर', hi: 'स्पीकर' },
  'camera': { ar: 'كاميرا', ne: 'क्यामेरा', hi: 'कैमरा' },
  'strap': { ar: 'سوار ساعة', ne: 'घडीको फित्ता', hi: 'घड़ी का पट्टा' },
  'holder': { ar: 'حامل', ne: 'होल्डर', hi: 'होल्डर' },
  'stand': { ar: 'ستاند', ne: 'स्ट्यान्ड', hi: 'स्टैंड' },
  'memory': { ar: 'ذاكرة', ne: 'मेमोरी', hi: 'मेमोरी' },

  // Brands
  'apple': { ar: 'أبل', ne: 'एप्पल', hi: 'एप्पल' },
  'iphone': { ar: 'آيفون', ne: 'आइफोन', hi: 'आईफोन' },
  'ipad': { ar: 'آيباد', ne: 'आइप्याड', hi: 'आईपैड' },
  'samsung': { ar: 'سامسونج', ne: 'सामसुङ', hi: 'सैमसंग' },
  'galaxy': { ar: 'جالاكسي', ne: 'ग्यालेक्सी', hi: 'गैलेक्सी' },
  'xiaomi': { ar: 'شاومي', ne: 'शाओमी', hi: 'शाओमी' },
  'redmi': { ar: 'ريدمي', ne: 'रेडमी', hi: 'रेडमी' },
  'poco': { ar: 'بوكو', ne: 'पोको', hi: 'पोको' },
  'oppo': { ar: 'أوبو', ne: 'ओप्पो', hi: 'ओप्पो' },
  'vivo': { ar: 'فيفو', ne: 'भिभो', hi: 'वीवो' },
  'realme': { ar: 'ريلمي', ne: 'रियलमी', hi: 'रियलमी' },
  'oneplus': { ar: 'ون بلس', ne: 'वनप्लस', hi: 'वनप्लस' },
  'huawei': { ar: 'هواوي', ne: 'हुवावे', hi: 'हुआवेई' },
  'honor': { ar: 'أونور', ne: 'होनर', hi: 'ऑनर' },
  'nokia': { ar: 'نوكيا', ne: 'नोकिया', hi: 'नोकिया' },
  'motorola': { ar: 'موتورولا', ne: 'मोटोरोला', hi: 'मोटोरोला' },
  'infinix': { ar: 'إنفينيكس', ne: 'इन्फिनिक्स', hi: 'इन्फिनिक्स' },
  'tecno': { ar: 'تكنو', ne: 'टेक्नो', hi: 'टेक्नो' },
  'itel': { ar: 'آيتل', ne: 'आइटेल', hi: 'आइटेल' },
  'google': { ar: 'جوجل', ne: 'गुगल', hi: 'गूगल' },
  'nothing': { ar: 'ناثينج', ne: 'नथिङ', hi: 'नथिंग' },
  'android': { ar: 'أندرويد', ne: 'एन्ड्रोइड', hi: 'एंड्रॉइड' },
  'keypad': { ar: 'أزرار', ne: 'किप्याड', hi: 'कीपैड' },
  'casio': { ar: 'كاسيو', ne: 'क्यासियो', hi: 'कैसियो' },
  'seiko': { ar: 'سيكو', ne: 'सेको', hi: 'सीको' },
  'rolex': { ar: 'رولكس', ne: 'रोलेक्स', hi: 'रोलेक्स' },
  'tissot': { ar: 'تيسو', ne: 'टिसोट', hi: 'टिसॉट' },
  'citizen': { ar: 'سيتيزن', ne: 'सिटिजन', hi: 'सिटिजन' },
  'fossil': { ar: 'فوسيل', ne: 'फोसिल', hi: 'फॉसिल' },
  'anker': { ar: 'أنكر', ne: 'एन्कर', hi: 'एंकर' },
  'baseus': { ar: 'بيسيوس', ne: 'बेसेस', hi: 'बेसियस' },
  'ugreen': { ar: 'يوجرين', ne: 'युग्रीन', hi: 'यूग्रीन' },
  'jbl': { ar: 'جي بي إل', ne: 'जेबिएल', hi: 'जेबीएल' },

  // Models / Specs / Colors
  'pro': { ar: 'برو', ne: 'प्रो', hi: 'प्रो' },
  'max': { ar: 'ماكس', ne: 'म्याक्स', hi: 'मैक्स' },
  'plus': { ar: 'بلس', ne: 'प्लस', hi: 'प्लस' },
  'ultra': { ar: 'ألترا', ne: 'अल्ट्रा', hi: 'अल्ट्रा' },
  'mini': { ar: 'ميني', ne: 'मिनी', hi: 'मिनी' },
  'lite': { ar: 'لايت', ne: 'लाइट', hi: 'लाइट' },
  'note': { ar: 'نوت', ne: 'नोट', hi: 'नोट' },
  'original': { ar: 'أصلي', ne: 'असली', hi: 'ओरिजिनल' },
  'new': { ar: 'جديد', ne: 'नयाँ', hi: 'नया' },
  'used': { ar: 'مستعمل', ne: 'पुरानो / सेकेन्ड ह्यान्ड', hi: 'इस्तेमाल किया हुआ' },
  'black': { ar: 'أسود', ne: 'कालो', hi: 'काला' },
  'white': { ar: 'أبيض', ne: 'सेतो', hi: 'सफेद' },
  'blue': { ar: 'أزرق', ne: 'निलो', hi: 'नीला' },
  'green': { ar: 'أخضر', ne: 'हरियो', hi: 'हरा' },
  'red': { ar: 'أحمر', ne: 'रातो', hi: 'लाल' },
  'gold': { ar: 'ذهبي', ne: 'सुनौलो', hi: 'सुनहरा' },
  'silver': { ar: 'فضي', ne: 'चाँदी', hi: 'चांदी' },
  'gray': { ar: 'رمادي', ne: 'खैरो', hi: 'ग्रे' },
  'grey': { ar: 'رمادي', ne: 'खैरो', hi: 'ग्रे' },
  'titanium': { ar: 'تيتانيوم', ne: 'टाइटानियम', hi: 'टाइटेनियम' },
  'natural': { ar: 'طبيعي', ne: 'प्राकृतिक', hi: 'नेचुरल' },
  'orange': { ar: 'برتقالي', ne: 'सुन्तला', hi: 'नारंगी' },
  'purple': { ar: 'بنفسجي', ne: 'बैजनी', hi: 'बैंगनी' },
  'pink': { ar: 'وردي', ne: 'गुलाबी', hi: 'गुलाबी' },
  'yellow': { ar: 'أصفر', ne: 'पहेंलो', hi: 'पीला' },
  'beige': { ar: 'بيج', ne: 'बेज', hi: 'बेज' },
  'brown': { ar: 'بني', ne: 'खैरो', hi: 'भूरा' },
  'rose': { ar: 'وردي', ne: 'गुलाबी', hi: 'रोज़' },
  'midnight': { ar: 'أسود ليلي', ne: 'मिडनाइट', hi: 'मिडनाइट' },
  'starlight': { ar: 'أبيض لؤلؤي', ne: 'स्टारलाइट', hi: 'स्टारलाइट' },
  'graphite': { ar: 'رمادي داكن', ne: 'ग्रेफाइट', hi: 'ग्रेफाइट' },
  'sierra': { ar: 'أزرق سييرا', ne: 'सिएरा', hi: 'सिएरा' },
  'dual sim': { ar: 'شريحتين', ne: 'डुअल सिम', hi: 'डुअल सिम' },
  '5g': { ar: '5G', ne: '५जी', hi: '5G' },
  '4g': { ar: '4G', ne: '४जी', hi: '4G' },
  'lte': { ar: 'LTE', ne: 'एलटीई', hi: 'LTE' },
  'type-c': { ar: 'تايب سي', ne: 'टाइप-सी', hi: 'टाइप-सी' },
  'usb-c': { ar: 'USB-C', ne: 'युएसबी-सी', hi: 'यूएसबी-सी' },
  'fast': { ar: 'سريع', ne: 'फास्ट', hi: 'फास्ट' },
  'wireless': { ar: 'لاسلكي', ne: 'वायरलेस', hi: 'वायरलेस' },
  'copy': { ar: 'كوبي / بديل', ne: 'कपी', hi: 'कॉपी' },
  'oled': { ar: 'شاشة OLED', ne: 'ओलेड डिस्प्ले', hi: 'ओलेड डिस्प्ले' },
  'amoled': { ar: 'شاشة AMOLED', ne: 'एमोलेड डिस्प्ले', hi: 'एमोलेड डिस्प्ले' },
  'back glass': { ar: 'زجاج خلفي', ne: 'पछाडिको सिसा', hi: 'बैक ग्लास' },
  'housing': { ar: 'هيكل / شاصي', ne: 'हाउसिङ / बडी', hi: 'हाउसिंग / बॉडी' },
  'sim tray': { ar: 'بيت شريحة', ne: 'सिम ट्रे', hi: 'सिम ट्रे' },
  'mic': { ar: 'مايكروفون', ne: 'माइक', hi: 'माइक' },
  'earpiece': { ar: 'سماعة أذن داخلية', ne: 'इयरपिस', hi: 'ईयरपीस' },
  'motherboard': { ar: 'لوحة أم', ne: 'मदरबोर्ड', hi: 'मदरबोर्ड' },
  'combo': { ar: 'شاشة كاملة', ne: 'कम्बो डिस्प्ले', hi: 'कॉम्बो डिस्प्ले' },
  'folder': { ar: 'شاشة كاملة', ne: 'फोल्डर डिस्प्ले', hi: 'फोल्डर डिस्प्ले' },
  'tempered': { ar: 'زجاج حماية', ne: 'टेम्पर्ड ग्लास', hi: 'टेम्पर्ड ग्लास' },
  'pouch': { ar: 'جراب', ne: 'पाउच / कभर', hi: 'पाउच' },
  'silicone': { ar: 'سيليكون', ne: 'सिलिकन', hi: 'सिलिकॉन' },
  'leather': { ar: 'جلد', ne: 'छाला', hi: 'लेदर' },
  'steel': { ar: 'ستيل', ne: 'स्टिल', hi: 'स्टील' },
  'series': { ar: 'سلسلة', ne: 'सिरिज', hi: 'सीरीज' },
  'fold': { ar: 'فولد', ne: 'फोल्ड', hi: 'फोल्ड' },
  'flip': { ar: 'فليب', ne: 'फ्लिप', hi: 'फ्लिप' },
  'pixel': { ar: 'بيكسل', ne: 'पिक्सेल', hi: 'पिक्सल' },
  'sony': { ar: 'سوني', ne: 'सोनी', hi: 'सोनी' },
  'garmin': { ar: 'جارمن', ne: 'गार्मिन', hi: 'गार्मिन' },
  'year': { ar: 'سنة', ne: 'वर्ष', hi: 'साल' },
  'months': { ar: 'أشهر', ne: 'महिना', hi: 'महीने' },
  'month': { ar: 'شهر', ne: 'महिना', hi: 'महीना' },
  'days': { ar: 'أيام', ne: 'दिन', hi: 'दिन' },
  'accessories': { ar: 'إكسسوارات', ne: 'सामानहरू', hi: 'एक्सेसरीज' },
  'accessory': { ar: 'إكسسوار', ne: 'सामान', hi: 'एक्सेसरी' },
  'spare': { ar: 'قطع غيار', ne: 'स्पेयर पार्ट', hi: 'स्पेयर पार्ट' },
  'parts': { ar: 'قطع غيار', ne: 'पार्ट्स', hi: 'पार्ट्स' },
  'spare parts': { ar: 'قطع غيار', ne: 'स्पेयर पार्ट्स', hi: 'स्पेयर पार्ट्स' },
  'software': { ar: 'برمجة / سوفتوير', ne: 'सफ्टवेयर', hi: 'सॉफ्टवेयर' },
  'unlock': { ar: 'فك قفل', ne: 'अनलक', hi: 'अनलॉक' },
  'unlocking': { ar: 'فك شفرة / قفل', ne: 'अनलकिङ', hi: 'अनलॉकिंग' },
  'format': { ar: 'فورمات', ne: 'फर्म्याट', hi: 'फॉर्मेट' },
  'installation': { ar: 'تركيب', ne: 'जडान', hi: 'इंस्टॉलेशन' },
  'cleaning': { ar: 'تنظيف', ne: 'सफाइ', hi: 'सफाई' },
  'diagnose': { ar: 'فحص', ne: 'जाँच', hi: 'जांच' },
  'airpods': { ar: 'إيربودز', ne: 'एयरपड्स', hi: 'एयरपॉड्स' },
  'headset': { ar: 'سماعة', ne: 'हेडसेट', hi: 'हेडसेट' },
  'touch': { ar: 'تاتش / لمس', ne: 'टच', hi: 'टच' },
  'frame': { ar: 'إطار', ne: 'फ्रेम', hi: 'फ्रेम' },
  'flex': { ar: 'فلاتة / كيبل', ne: 'फ्लेक्स', hi: 'फ्लेक्स' },
  'belt': { ar: 'سير ساعة', ne: 'बेल्ट', hi: 'बेल्ट' },
  'band': { ar: 'سوار', ne: 'ब्यान्ड', hi: 'बैंड' },
  'protector': { ar: 'واقي', ne: 'प्रोटेक्टर', hi: 'प्रोटेक्टर' },
  'fast charger': { ar: 'شاحن سريع', ne: 'फास्ट चार्जर', hi: 'फास्ट चार्जर' },
  'data cable': { ar: 'كيبل بيانات', ne: 'डाटा केबल', hi: 'डाटा केबल' },
  'sim': { ar: 'شريحة', ne: 'सिम', hi: 'सिम' },
  'card reader': { ar: 'قارئ بطاقات', ne: 'कार्ड रिडर', hi: 'कार्ड रीडर' },
  'pendrive': { ar: 'فلاش ميموري', ne: 'पेनड्राइभ', hi: 'पेनड्राइव' },
  'flash': { ar: 'فلاش', ne: 'फ्ल्यास', hi: 'फ्लैश' },
  // Shop, Company & Location Terms (for full Arabic/Hindi/Nepali bill headers & party names)
  'magic': { ar: 'ماجيك', ne: 'म्याजिक', hi: 'मैजिक' },
  'magic phone': { ar: 'ماجيك فون', ne: 'म्याजिक फोन', hi: 'मैजिक फोन' },
  'sahaniya': { ar: 'الشحانية', ne: 'सहानिया', hi: 'सहानिया' },
  'shahaniya': { ar: 'الشحانية', ne: 'शहानिया', hi: 'शहानिया' },
  'doha': { ar: 'الدوحة', ne: 'दोहा', hi: 'दोहा' },
  'qatar': { ar: 'قطر', ne: 'कतार', hi: 'कतर' },
  'trading': { ar: 'للتجارة', ne: 'ट्रेडिङ', hi: 'ट्रेडिंग' },
  'electronics': { ar: 'للإلكترونيات', ne: 'इलेक्ट्रोनिक्स', hi: 'इलेक्ट्रॉनिक्स' },
  'telecom': { ar: 'للاتصالات', ne: 'टेलिकम', hi: 'टेलीकॉम' },
  'communications': { ar: 'للاتصالات', ne: 'कम्युनिकेसन्स', hi: 'कम्युनिकेशंस' },
  'center': { ar: 'مركز', ne: 'सेन्टर', hi: 'सेंटर' },
  'centre': { ar: 'مركز', ne: 'सेन्टर', hi: 'सेंटर' },
  'shop': { ar: 'محل', ne: 'पसल', hi: 'शॉप' },
  'store': { ar: 'متجر', ne: 'स्टोर', hi: 'स्टोर' },
  'branch': { ar: 'فرع', ne: 'शाखा', hi: 'ब्रांच' },
  'company': { ar: 'شركة', ne: 'कम्पनी', hi: 'कंपनी' },
  'general': { ar: 'العامة', ne: 'जनरल', hi: 'जनरल' },
  'gallery': { ar: 'جاليري', ne: 'ग्यालरी', hi: 'गैलरी' },
  'world': { ar: 'عالم', ne: 'वर्ल्ड', hi: 'वर्ल्ड' },
  'zone': { ar: 'زون', ne: 'जोन', hi: 'जोन' },
  'star': { ar: 'ستار', ne: 'स्टार', hi: 'स्टार' },
  'royal': { ar: 'رويال', ne: 'रोयल', hi: 'रॉयल' },
  'express': { ar: 'إكسبريس', ne: 'एक्सप्रेस', hi: 'एक्सप्रेस' },
  'blue max': { ar: 'بلو ماكس', ne: 'ब्लु म्याक्स', hi: 'ब्लू मैक्स' },
  'bluetooth': { ar: 'بلوتوث', ne: 'ब्लुटुथ', hi: 'ब्लूटूथ' },
  'magnetic': { ar: 'مغناطيسي', ne: 'म्याग्नेटिक', hi: 'मैग्नेटिक' },
  'mohammed': { ar: 'محمد', ne: 'मोहम्मद', hi: 'मोहम्मद' },
  'muhammad': { ar: 'محمد', ne: 'मुहम्मद', hi: 'मुहम्मद' },
  'ahmed': { ar: 'أحمد', ne: 'अहमद', hi: 'अहमद' },
  'ali': { ar: 'علي', ne: 'अली', hi: 'अली' },
  'khan': { ar: 'خان', ne: 'खान', hi: 'खान' },
  'al': { ar: 'ال', ne: 'अल', hi: 'अल' },
  'main store': { ar: 'المخزن الرئيسي', ne: 'मुख्य स्टोर', hi: 'मेन स्टोर' },
  'head office': { ar: 'المكتب الرئيسي', ne: 'मुख्य कार्यालय', hi: 'हेड ऑफिस' },
  'main': { ar: 'الرئيسي', ne: 'मुख्य', hi: 'मुख्य' },
  'division': { ar: 'قسم', ne: 'विभाग', hi: 'डिवीजन' },
  'department': { ar: 'قسم', ne: 'विभाग', hi: 'विभाग' },
  'wholesale': { ar: 'الجملة', ne: 'थोक', hi: 'थोक' },
  'retail': { ar: 'التجزئة', ne: 'खुद्रा', hi: 'खुदरा' },
  'mobiles': { ar: 'الهواتف النقالة', ne: 'मोबाइलहरू', hi: 'मोबाइल्स' },
  'office': { ar: 'مكتب', ne: 'कार्यालय', hi: 'ऑफिस' },
  'perfume': { ar: 'عطر', ne: 'अत्तर / पर्फ्युम', hi: 'परफ्यूम / इत्र' },
  'perfumes': { ar: 'عطور', ne: 'पर्फ्युमहरू', hi: 'परफ्यूम' },
  'oud': { ar: 'عود', ne: 'ऊद', hi: 'ऊद' },
  'gift': { ar: 'هدية', ne: 'उपहार', hi: 'गिफ्ट' },
  'luxury': { ar: 'فاخر', ne: 'लक्जरी', hi: 'लक्ज़री' },
  'supervisor': { ar: 'المشرف', ne: 'सुपरभाइजर', hi: 'सुपरवाइजर' },
  'building': { ar: 'مبنى', ne: 'भवन', hi: 'बिल्डिंग' },
  'street': { ar: 'شارع', ne: 'सडक', hi: 'स्ट्रीट' },
};

const TRANSLATION_CACHE_KEY = 'my_erp_multilang_cache_v1';
const memoryTranslationCache = new Map<string, string>();
let localCacheHydrated = false;

function hydrateTranslationCacheOnce() {
  if (localCacheHydrated) return;
  localCacheHydrated = true;
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const raw = window.localStorage.getItem(TRANSLATION_CACHE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === 'string' && v.trim()) {
          memoryTranslationCache.set(k, v);
        }
      }
    }
  } catch {}
}

function persistTranslationCacheEntry(cacheKey: string, value: string) {
  memoryTranslationCache.set(cacheKey, value);
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    if (memoryTranslationCache.size > 1500) {
      const firstKey = memoryTranslationCache.keys().next().value;
      if (firstKey) memoryTranslationCache.delete(firstKey);
    }
    const obj: Record<string, string> = {};
    memoryTranslationCache.forEach((v, k) => {
      obj[k] = v;
    });
    window.localStorage.setItem(TRANSLATION_CACHE_KEY, JSON.stringify(obj));
  } catch {}
}

function isModelOrCodeToken(token: string): boolean {
  // Keep alphanumeric model/spec codes (e.g. A15, S24, 5G, 128GB, 20W, USB-C) intact
  if (/^\d+$/.test(token)) return true;
  if (/[0-9]/.test(token) && /[a-zA-Z]/.test(token)) return true;
  if (token.length <= 2 && /^[A-Z0-9]+$/.test(token)) return true;
  return false;
}

function transliterateWordToArabic(word: string): string {
  const lower = word.toLowerCase();
  if (!/^[a-z]+$/.test(lower)) return word;
  const digraphs: [string, string][] = [
    ['sh', 'ش'],
    ['ch', 'تش'],
    ['th', 'ث'],
    ['ph', 'ف'],
    ['kh', 'خ'],
    ['gh', 'غ'],
    ['ee', 'ي'],
    ['oo', 'و'],
    ['ou', 'و'],
    ['ai', 'اي'],
    ['ay', 'اي'],
  ];
  const singles: Record<string, string> = {
    a: 'ا',
    b: 'ب',
    c: 'ك',
    d: 'د',
    e: 'ي',
    f: 'ف',
    g: 'ج',
    h: 'ه',
    i: 'ي',
    j: 'ج',
    k: 'ك',
    l: 'ل',
    m: 'م',
    n: 'ن',
    o: 'و',
    p: 'ب',
    q: 'ق',
    r: 'ر',
    s: 'س',
    t: 'ت',
    u: 'و',
    v: 'ف',
    w: 'و',
    x: 'كس',
    y: 'ي',
    z: 'ز',
  };
  let out = '';
  let i = 0;
  while (i < lower.length) {
    let matched = false;
    for (const [dg, ar] of digraphs) {
      if (lower.startsWith(dg, i)) {
        out += ar;
        i += dg.length;
        matched = true;
        break;
      }
    }
    if (!matched) {
      const ch = lower[i];
      // Skip silent trailing 'e' on longer words
      if (ch === 'e' && i === lower.length - 1 && lower.length > 3) {
        i++;
        continue;
      }
      out += singles[ch] || ch;
      i++;
    }
  }
  return out || word;
}

function transliterateWordToDevanagari(word: string): string {
  const lower = word.toLowerCase();
  if (!/^[a-z]+$/.test(lower)) return word;
  const digraphs: [string, string][] = [
    ['sh', 'श'],
    ['ch', 'च'],
    ['th', 'थ'],
    ['ph', 'फ'],
    ['kh', 'ख'],
    ['gh', 'घ'],
    ['bh', 'भ'],
    ['dh', 'ध'],
    ['jh', 'झ'],
    ['ee', 'ई'],
    ['oo', 'ऊ'],
    ['ai', 'ऐ'],
    ['au', 'औ'],
  ];
  const singles: Record<string, string> = {
    a: 'अ',
    b: 'ब',
    c: 'क',
    d: 'ड',
    e: 'ए',
    f: 'फ',
    g: 'ग',
    h: 'ह',
    i: 'इ',
    j: 'ज',
    k: 'क',
    l: 'ल',
    m: 'म',
    n: 'न',
    o: 'ओ',
    p: 'प',
    q: 'क',
    r: 'र',
    s: 'स',
    t: 'ट',
    u: 'उ',
    v: 'व',
    w: 'व',
    x: 'क्स',
    y: 'य',
    z: 'ज़',
  };
  let out = '';
  let i = 0;
  while (i < lower.length) {
    let matched = false;
    for (const [dg, dv] of digraphs) {
      if (lower.startsWith(dg, i)) {
        out += dv;
        i += dg.length;
        matched = true;
        break;
      }
    }
    if (!matched) {
      const ch = lower[i];
      if (ch === 'e' && i === lower.length - 1 && lower.length > 3) {
        i++;
        continue;
      }
      out += singles[ch] || ch;
      i++;
    }
  }
  return out || word;
}

export function getEffectiveLocalLang(secLang?: PrintingLanguage | Language): Exclude<PrintingLanguage, 'none'> {
  if (secLang === 'ar' || secLang === 'ne' || secLang === 'hi') return secLang;
  return 'ar';
}

export function instantTranslate(input: string, targetLang: PrintingLanguage | Language = 'none'): string {
  if (!input || !input.trim() || targetLang === 'none' || targetLang === 'en') return '';
  hydrateTranslationCacheOnce();

  const rawTrimmed = input.trim();
  const cacheKey = `${targetLang}::${rawTrimmed.toLowerCase()}`;
  const cachedHit = memoryTranslationCache.get(cacheKey);
  if (cachedHit) return cachedHit;

  try {
    const trimmed = rawTrimmed.toLowerCase();
    const dictKey = targetLang as keyof MultiLangEntry;

    if (MULTI_DICTIONARY[trimmed]) {
      const exact = MULTI_DICTIONARY[trimmed][dictKey];
      persistTranslationCacheEntry(cacheKey, exact);
      return exact;
    }

    // Check multi-word phrases first (e.g. "magic phone", "blue max", "fast charger", "screen protector")
    let working = rawTrimmed;
    const phraseKeys = Object.keys(MULTI_DICTIONARY)
      .filter((k) => k.includes(' '))
      .sort((a, b) => b.length - a.length);
    for (const pk of phraseKeys) {
      const re = new RegExp(`\\b${pk.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi');
      if (re.test(working)) {
        working = working.replace(re, MULTI_DICTIONARY[pk][dictKey]);
      }
    }

    // Tokenize on whitespace and hyphens/slashes while preserving separators cleanly
    const tokens = working.split(/(\s+|[-/]+)/);
    const result = tokens
      .map((chunk) => {
        if (!chunk || /^[\s\-/]+$/.test(chunk)) return chunk;
        // Already non-Latin (Arabic / Devanagari)? Keep untouched
        if (/[^\u0000-\u007F]/.test(chunk)) return chunk;
        const clean = chunk.toLowerCase().replace(/[^\w-]/g, '');
        if (!clean) return chunk;
        if (MULTI_DICTIONARY[clean]) {
          return MULTI_DICTIONARY[clean][dictKey];
        }
        if (isModelOrCodeToken(chunk)) {
          return chunk;
        }
        // Phonetic transliteration for unknown English names (shops, customers, brands)
        if (/^[a-zA-Z]+$/.test(clean) && clean.length >= 2) {
          return targetLang === 'ar'
            ? transliterateWordToArabic(clean)
            : transliterateWordToDevanagari(clean);
        }
        return chunk;
      })
      .join('')
      .replace(/\s{2,}/g, ' ')
      .trim();

    const finalOut = result || rawTrimmed;
    persistTranslationCacheEntry(cacheKey, finalOut);
    return finalOut;
  } catch {
    return rawTrimmed;
  }
}

export function autoTranslateText(input: string, targetLang: PrintingLanguage | Language = 'none'): string {
  return instantTranslate(input, targetLang);
}

/**
 * Generates cached dictionary translations for all supported secondary languages
 * so saved products retain their translated names without overwriting English.
 */
export function autoTranslateAll(input: string): Partial<Record<Language, string>> {
  const clean = (input || '').trim();
  if (!clean) return {};
  return {
    en: clean,
    ar: instantTranslate(clean, 'ar') || clean,
    ne: instantTranslate(clean, 'ne') || clean,
    hi: instantTranslate(clean, 'hi') || clean,
  };
}

/**
 * Merges auto-translated text with any manually edited non-empty translations
 * so manual edits in Arabic/Nepali/Hindi are never overwritten.
 */
export function getMultilingualNames(
  nameEn: string,
  existingTranslations?: Partial<Record<Language, string>>
): Record<Language, string> {
  const auto = autoTranslateAll(nameEn);
  const cleanEn = (nameEn || '').trim();
  return {
    en: existingTranslations?.en?.trim() || cleanEn,
    ar: existingTranslations?.ar?.trim() || auto.ar || cleanEn,
    ne: existingTranslations?.ne?.trim() || auto.ne || cleanEn,
    hi: existingTranslations?.hi?.trim() || auto.hi || cleanEn,
  };
}

/**
 * Resolves the translated secondary label using cached translations first,
 * falling back to explicit localName or dictionary translation — never mutating nameEn.
 */
export function resolveTranslatedName(
  nameEn: string,
  targetLang: PrintingLanguage | Language = 'none',
  cached?: Partial<Record<Language, string>>,
  fallbackLocal?: string
): string {
  if (!nameEn || targetLang === 'none' || targetLang === 'en') return '';
  if (cached && cached[targetLang]) return cached[targetLang]!;
  if (fallbackLocal && fallbackLocal.trim()) return fallbackLocal.trim();
  return instantTranslate(nameEn, targetLang);
}

/**
 * Normalizes standalone 4G / 5G tokens to uppercase while preserving surrounding text.
 */
export function normalizeNetworkTagCase(text: string): string {
  if (!text) return '';
  return text.replace(/(^|[\s/(\-_])(4g|5g)(?=$|[\s/)\-_])/gi, (_, prefix: string, tag: string) => `${prefix}${tag.toUpperCase()}`);
}

/**
 * Extracts the latest 5G or 4G network tag present in a product/model string.
 */
export function extractNetworkTag(text: string): '5G' | '4G' | '' {
  if (!text) return '';
  const matches = text.match(/(?:^|[\s/(\-_])(5g|4g)(?=$|[\s/)\-_])/gi);
  if (!matches || matches.length === 0) return '';
  const last = matches[matches.length - 1].toUpperCase();
  if (last.includes('5G')) return '5G';
  if (last.includes('4G')) return '4G';
  return '';
}

/**
 * Cleanly combines Product Name and Model Name without duplicating tokens
 * that are already part of Product Name (e.g., "Samsung" + "A15 5G" => "Samsung A15 5G",
 * "Samsung A15" + "A15 5G" => "Samsung A15 5G").
 */
export function combineProductAndModelName(productName: string, modelName?: string): string {
  const cleanName = (productName || '').trim();
  const cleanModel = (modelName || '').trim();
  if (!cleanName) return normalizeNetworkTagCase(cleanModel);
  if (!cleanModel) return normalizeNetworkTagCase(cleanName);

  const nameTokens = new Set(
    cleanName
      .toLowerCase()
      .replace(/[^a-z0-9\s-]+/g, ' ')
      .split(/[\s-]+/)
      .filter(Boolean)
  );
  const extraModelTokens = cleanModel
    .split(/\s+/)
    .filter((tok) => {
      const normalized = tok.toLowerCase().replace(/[^a-z0-9-]+/g, '');
      if (!normalized) return false;
      const subParts = normalized.split('-').filter(Boolean);
      return !subParts.every((p) => nameTokens.has(p));
    });

  const combined = extraModelTokens.length > 0 ? `${cleanName} ${extraModelTokens.join(' ')}` : cleanName;
  return normalizeNetworkTagCase(combined).replace(/\s{2,}/g, ' ').trim();
}

/**
 * Ensures 5G or 4G from the English product/model name is cleanly reflected in the Local Name (Arabic/etc.),
 * updating opposite tags (4G <-> 5G) without wiping user-entered local text.
 */
export function syncNetworkTagInLocalName(currentLocal: string, sourceText: string): string {
  const cleanLocal = (currentLocal || '').trim();
  const netTag = extractNetworkTag(sourceText);
  if (!netTag || !cleanLocal) return cleanLocal;

  const opposite = netTag === '5G' ? '4G' : '5G';
  const sameRegex = new RegExp(`(^|[\\s/(\\-_])${netTag}(?=$|[\\s/)\\-_])`, 'i');
  const oppRegex = new RegExp(`(^|[\\s/(\\-_])${opposite}(?=$|[\\s/)\\-_])`, 'gi');

  if (sameRegex.test(cleanLocal)) {
    return cleanLocal.replace(new RegExp(`(^|[\\s/(\\-_])${netTag}(?=$|[\\s/)\\-_])`, 'gi'), `$1${netTag}`);
  }
  if (oppRegex.test(cleanLocal)) {
    return cleanLocal.replace(oppRegex, `$1${netTag}`);
  }
  return `${cleanLocal} ${netTag}`;
}

/**
 * Generates the live auto-translated Local Name (Arabic/Hindi/Nepali) from Product Name + Model Name,
 * guaranteeing that 5G / 4G is always preserved cleanly in the translated result.
 */
export function buildAutoLocalProductName(
  productName: string,
  modelName: string | undefined,
  targetLang: PrintingLanguage | Language
): string {
  const combined = combineProductAndModelName(productName, modelName);
  if (!combined) return '';
  const translated = resolveTranslatedName(combined, targetLang);
  return syncNetworkTagInLocalName(translated, combined);
}

export function getSecondaryInvoiceLabels(lang: PrintingLanguage) {
  if (lang === 'ar') {
    return {
      dir: 'rtl' as const,
      invoiceTitle: 'فاتورة',
      customer: 'العميل',
      invoice: 'فاتورة مبيعات',
      vatInvoice: 'فاتورة ضريبية',
      item: 'الصنف',
      qty: 'الكمية',
      price: 'السعر',
      total: 'الإجمالي',
      paid: 'المدفوع',
      balance: 'المتبقي',
      warrantyTitle: 'شهادة الضمان',
      customerCopy: 'نسخة العميل',
      shopCopy: 'نسخة المحل / مزود الضمان',
      purchaseDate: 'تاريخ الشراء',
      expiryDate: 'تاريخ انتهاء الضمان',
      warrantyPeriod: 'مدة الضمان',
      serialImei: 'الرقم التسلسلي / IMEI',
      thankYou: 'شكراً لتعاملكم معنا!',
    };
  }
  if (lang === 'ne') {
    return {
      dir: 'ltr' as const,
      invoiceTitle: 'बिल',
      customer: 'ग्राहक',
      invoice: 'बिक्री बिल',
      vatInvoice: 'भ्याट कर बीजक',
      item: 'विवरण',
      qty: 'परिमाण',
      price: 'दर',
      total: 'जम्मा रकम',
      paid: 'भुक्तानी',
      balance: 'बाँकी',
      warrantyTitle: 'वारेन्टी प्रमाणपत्र',
      customerCopy: 'ग्राहक प्रति',
      shopCopy: 'पसल / वारेन्टी प्रदायक प्रति',
      purchaseDate: 'खरिद मिति',
      expiryDate: 'वारेन्टी समाप्ति मिति',
      warrantyPeriod: 'वारेन्टी अवधि',
      serialImei: 'सिरियल नं / IMEI',
      thankYou: 'हाम्रो पसलमा आउनुभएकोमा धन्यवाद!',
    };
  }
  if (lang === 'hi') {
    return {
      dir: 'ltr' as const,
      invoiceTitle: 'चालान',
      customer: 'ग्राहक',
      invoice: 'बिक्री चालान',
      vatInvoice: 'वैट कर चालान',
      item: 'विवरण',
      qty: 'मात्रा',
      price: 'दर',
      total: 'कुल राशि',
      paid: 'भुगतान',
      balance: 'शेष राशि',
      warrantyTitle: 'वारंटी प्रमाणपत्र',
      customerCopy: 'ग्राहक प्रति',
      shopCopy: 'दुकान / वारंटी प्रदाता प्रति',
      purchaseDate: 'खरीद तिथि',
      expiryDate: 'वारंटी समाप्ति तिथि',
      warrantyPeriod: 'वारंटी अवधि',
      serialImei: 'सीरियल नं / IMEI',
      thankYou: 'आपकी खरीदारी के लिए धन्यवाद!',
    };
  }
  return {
    dir: 'ltr' as const,
    invoiceTitle: 'Invoice',
    customer: 'Customer',
    invoice: 'Sales Invoice',
    vatInvoice: 'Tax Invoice',
    item: 'Item',
    qty: 'Qty',
    price: 'Price',
    total: 'Total',
    paid: 'Paid',
    balance: 'Balance',
    warrantyTitle: 'Warranty Certificate',
    customerCopy: 'COPY 1: CUSTOMER COPY',
    shopCopy: 'COPY 2: SHOP / WARRANTY PROVIDER COPY',
    purchaseDate: 'Purchase Date',
    expiryDate: 'Expiry Date',
    warrantyPeriod: 'Warranty Period',
    serialImei: 'Serial / IMEI',
    thankYou: 'Thank you for your business!',
  };
}
