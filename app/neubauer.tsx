import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";

import { AppHeader, COLORS, MedicalBanner, PrimaryButton, SectionTitle, StatusPill } from "@/components/clinical-ui";
import { ScreenContainer } from "@/components/screen-container";
import { loadSamples, upsertSample } from "@/lib/sample-store";
import type { SampleRecord } from "@/lib/sample-types";
import { calculateImprovedNeubauerConcentration, type ImprovedNeubauerResult } from "@/shared/improved-neubauer";

function NumberField({ label, value, onChangeText, placeholder, unit }: { label: string; value: string; onChangeText: (value: string) => void; placeholder: string; unit?: string }) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}{unit ? ` (${unit})` : ""}</Text>
      <TextInput value={value} onChangeText={onChangeText} keyboardType="decimal-pad" placeholder={placeholder} placeholderTextColor="#94A3B8" style={styles.input} />
    </View>
  );
}

export default function ImprovedNeubauerScreen() {
  const router = useRouter();
  const [samples, setSamples] = useState<SampleRecord[]>([]);
  const [sampleId, setSampleId] = useState("");
  const [countA, setCountA] = useState("");
  const [areaA, setAreaA] = useState("");
  const [countB, setCountB] = useState("");
  const [areaB, setAreaB] = useState("");
  const [depth, setDepth] = useState("");
  const [dilution, setDilution] = useState("");
  const [result, setResult] = useState<ImprovedNeubauerResult | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useFocusEffect(useCallback(() => {
    let active = true;
    loadSamples().then((items) => {
      if (!active) return;
      setSamples(items);
      if (!sampleId && items[0]) setSampleId(items[0].id);
    });
    return () => { active = false; };
  }, [sampleId]));

  const selectedSample = useMemo(() => samples.find((item) => item.id === sampleId), [samples, sampleId]);

  function calculate() {
    try {
      const calculated = calculateImprovedNeubauerConcentration({
        chamberDepthMm: Number(depth),
        dilutionFactor: Number(dilution),
        replicates: [
          { count: Number(countA), countedAreaMm2: Number(areaA) },
          { count: Number(countB), countedAreaMm2: Number(areaB) },
        ],
      });
      setResult(calculated);
      setError("");
    } catch (cause) {
      setResult(null);
      setError(cause instanceof Error ? cause.message : "تعذر إجراء الحساب. راجع المدخلات.");
    }
  }

  async function save() {
    if (!selectedSample || !result) {
      Alert.alert("بيانات غير مكتملة", "اختر عينة واحسب التركيز أولًا.");
      return;
    }
    setSaving(true);
    try {
      const nextSample: SampleRecord = {
        ...selectedSample,
        improvedNeubauerCount: {
          method: "improved-neubauer-manual-count",
          chamberDepthMm: Number(depth),
          dilutionFactor: Number(dilution),
          replicates: [
            { count: Number(countA), countedAreaMm2: Number(areaA) },
            { count: Number(countB), countedAreaMm2: Number(areaB) },
          ],
          result,
          savedAt: new Date().toISOString(),
        },
      };
      const next = await upsertSample(nextSample);
      setSamples(next);
      Alert.alert("تم الحفظ", "تم حفظ نتيجة العدّ وربطها بسجل العينة على الجهاز.");
    } catch {
      Alert.alert("تعذر الحفظ", "لم يتم حفظ النتيجة. حاول مرة أخرى.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <ScreenContainer>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <Pressable onPress={() => router.back()} style={styles.back}><MaterialIcons name="arrow-forward" size={20} color={COLORS.navy} /><Text style={styles.backText}>رجوع</Text></Pressable>
        <AppHeader eyebrow="Manual concentration workflow" title="عدّ Improved Neubauer" />
        <MedicalBanner compact />
        <View style={styles.hero}>
          <View style={styles.heroTop}><StatusPill label="حساب محلي" tone="success" icon="lock" /><MaterialIcons name="grid-on" size={25} color="#8FE3D7" /></View>
          <Text style={styles.heroTitle}>تسجيل مكررين مستقلين</Text>
          <Text style={styles.heroBody}>أدخل العدد والمساحة الفعلية التي تم عدّها لكل مكرر، ثم عمق الحجرة ومعامل التخفيف. لا يفترض التطبيق مساحة مربعات أو عمقًا تلقائيًا.</Text>
        </View>

        <SectionTitle title="ربط النتيجة بالعينة" detail="سيتم حفظ الحساب داخل سجل العينة المختارة محليًا" />
        <View style={styles.card}>
          {samples.length ? <View style={styles.chips}>{samples.map((sample) => <Pressable key={sample.id} onPress={() => { setSampleId(sample.id); setResult(null); }} style={[styles.chip, sampleId === sample.id && styles.chipActive]}><Text style={[styles.chipText, sampleId === sample.id && styles.chipTextActive]}>{sample.id}</Text></Pressable>)}</View> : <Text style={styles.helper}>لا توجد عينات محفوظة. أنشئ عينة أولًا ثم ارجع لهذه الشاشة.</Text>}
          <Text style={styles.selected}>العينة المختارة: {selectedSample?.id ?? "—"}</Text>
        </View>

        <SectionTitle title="بيانات غرفة العد" detail="استخدم القيم المقاسة أو المحددة في بروتوكول المختبر" />
        <View style={styles.card}>
          <NumberField label="عمق الحجرة" unit="mm" value={depth} onChangeText={(value) => { setDepth(value); setResult(null); }} placeholder="مثال: 0.1 بعد التحقق" />
          <NumberField label="معامل التخفيف" value={dilution} onChangeText={(value) => { setDilution(value); setResult(null); }} placeholder="مثال: 20 أو 1 دون تخفيف" />
        </View>

        <SectionTitle title="المكرر الأول" detail="العدد والمساحة الفعلية المجمعة لهذا المكرر" />
        <View style={styles.card}>
          <NumberField label="عدد الحيوانات المنوية" value={countA} onChangeText={(value) => { setCountA(value); setResult(null); }} placeholder="عدد صحيح" />
          <NumberField label="مساحة العد الفعلية" unit="mm²" value={areaA} onChangeText={(value) => { setAreaA(value); setResult(null); }} placeholder="المساحة التي تم عدّها" />
        </View>

        <SectionTitle title="المكرر الثاني" detail="عدّ مستقل؛ لا تكرر بيانات المكرر الأول تلقائيًا" />
        <View style={styles.card}>
          <NumberField label="عدد الحيوانات المنوية" value={countB} onChangeText={(value) => { setCountB(value); setResult(null); }} placeholder="عدد صحيح" />
          <NumberField label="مساحة العد الفعلية" unit="mm²" value={areaB} onChangeText={(value) => { setAreaB(value); setResult(null); }} placeholder="المساحة التي تم عدّها" />
          <PrimaryButton label="حساب التركيز" icon="calculate" onPress={calculate} />
          {error ? <Text style={styles.error}>{error}</Text> : null}
        </View>

        {result ? <View style={styles.resultCard}>
          <Text style={styles.resultEyebrow}>النتيجة الحسابية المجمعة</Text>
          <Text style={styles.resultValue}>{result.concentrationMillionPerMl.toFixed(2)}</Text>
          <Text style={styles.resultUnit}>مليون/مل</Text>
          <View style={styles.resultRow}><Text style={styles.resultLabel}>المكرر الأول</Text><Text style={styles.resultNumber}>{result.replicateConcentrationsMillionPerMl[0].toFixed(2)} مليون/مل</Text></View>
          <View style={styles.resultRow}><Text style={styles.resultLabel}>المكرر الثاني</Text><Text style={styles.resultNumber}>{result.replicateConcentrationsMillionPerMl[1].toFixed(2)} مليون/مل</Text></View>
          <View style={styles.resultRow}><Text style={styles.resultLabel}>إجمالي العدد</Text><Text style={styles.resultNumber}>{result.totalCount}</Text></View>
          <View style={styles.resultRow}><Text style={styles.resultLabel}>الحجم المعدود</Text><Text style={styles.resultNumber}>{result.totalCountedVolumeUl.toFixed(5)} µL</Text></View>
          {result.warnings.map((warning, index) => <Text key={index} style={styles.warning}>تنبيه: {warning}</Text>)}
          <PrimaryButton label={saving ? "جاري الحفظ…" : "حفظ النتيجة في العينة"} icon="save" onPress={save} disabled={!selectedSample || saving} loading={saving} />
        </View> : null}

        <View style={styles.notice}><MaterialIcons name="science" size={18} color={COLORS.warning} /><Text style={styles.noticeText}>هذه نسخة عدّ يدوي وحساب تركيز. لا تتعرف على مربعات الشريحة أو تعدّ الخلايا من الصورة تلقائيًا، ولا تمثل اعتمادًا سريريًا أو تحققًا من مطابقة WHO.</Text></View>
      </ScrollView>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  content: { padding: 18, paddingBottom: 42, gap: 9 },
  back: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 5, paddingVertical: 4 },
  backText: { color: COLORS.navy, fontSize: 12, fontWeight: "800" },
  hero: { backgroundColor: COLORS.navy, borderRadius: 20, padding: 17, gap: 9, marginBottom: 8 },
  heroTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  heroTitle: { color: "#FFFFFF", fontSize: 19, fontWeight: "900", textAlign: "right" },
  heroBody: { color: "#D5E4EC", fontSize: 12, lineHeight: 20, textAlign: "right" },
  card: { backgroundColor: COLORS.paper, borderColor: COLORS.line, borderWidth: 1, borderRadius: 16, padding: 14, gap: 11, marginBottom: 9 },
  field: { gap: 5 },
  label: { color: COLORS.ink, fontSize: 12, fontWeight: "800", textAlign: "right" },
  input: { backgroundColor: "#F8FAFC", borderColor: COLORS.line, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 11, color: COLORS.navy, textAlign: "right" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  chip: { borderWidth: 1, borderColor: COLORS.line, borderRadius: 10, paddingHorizontal: 9, paddingVertical: 7, backgroundColor: "#FFFFFF" },
  chipActive: { borderColor: COLORS.tealDark, backgroundColor: "#EAF7F5" },
  chipText: { color: COLORS.muted, fontSize: 10, fontWeight: "700" },
  chipTextActive: { color: COLORS.tealDark },
  selected: { color: COLORS.navy, fontSize: 11, fontWeight: "800", textAlign: "right" },
  helper: { color: COLORS.muted, fontSize: 11, textAlign: "right", lineHeight: 18 },
  resultCard: { backgroundColor: "#EAF7F5", borderColor: "#B8E2DA", borderWidth: 1, borderRadius: 17, padding: 15, gap: 10, marginBottom: 10 },
  resultEyebrow: { color: COLORS.tealDark, fontSize: 11, fontWeight: "800", textAlign: "center" },
  resultValue: { color: COLORS.navy, fontSize: 34, fontWeight: "900", textAlign: "center" },
  resultUnit: { color: COLORS.tealDark, fontSize: 12, fontWeight: "800", textAlign: "center", marginTop: -8 },
  resultRow: { flexDirection: "row", justifyContent: "space-between", borderTopWidth: 1, borderColor: "#CDE9E3", paddingTop: 8 },
  resultLabel: { color: COLORS.muted, fontSize: 11 },
  resultNumber: { color: COLORS.navy, fontSize: 11, fontWeight: "800" },
  warning: { color: COLORS.warning, fontSize: 11, lineHeight: 17, textAlign: "right" },
  error: { color: COLORS.danger, fontSize: 12, lineHeight: 18, textAlign: "right" },
  notice: { flexDirection: "row", alignItems: "center", gap: 9, backgroundColor: "#FFF5E6", borderColor: "#F5D8A8", borderWidth: 1, borderRadius: 13, padding: 12 },
  noticeText: { flex: 1, color: "#754B12", fontSize: 11, lineHeight: 18, textAlign: "right" },
});
