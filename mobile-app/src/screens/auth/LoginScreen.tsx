import { colors, radius, shadow } from '../../theme';
import React, { useState, useContext, useEffect, useRef, useCallback } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet,
  ActivityIndicator, Alert, KeyboardAvoidingView, Platform,
  ScrollView, Dimensions, Animated, Easing,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { AuthContext } from '../../context/AuthContext';
import { useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { FieldError } from '../../components/FormField';
import { useLanguage } from '../../context/LanguageContext';
import { GoogleSignInButton } from '../../components/GoogleSignInButton';
import { IS_GOOGLE_SIGNIN_CONFIGURED } from '../../constants/googleConfig';
import { useBrand } from '../../context/BrandContext';
import {
  loadRememberedCredentials,
  saveRememberedCredentials,
  clearRememberedCredentials,
} from '../../services/rememberedCredentials';

const { height: SCREEN_H } = Dimensions.get('window');
const BRAND_BLUE = colors.primary;

const FEATURE_PILLS: { icon: keyof typeof Ionicons.glyphMap; label: string }[] = [
  { icon: 'water-outline', label: 'Pure & Tested' },
  { icon: 'flash-outline', label: 'Fast Delivery' },
  { icon: 'location-outline', label: 'Live Tracking' },
];

/** Accent bar under the greeting, and the light that travels along it. */
const ACCENT_W = 56;
const ACCENT_SHEEN_W = 18;

/**
 * Animation runs on RN's built-in Animated API rather than Reanimated, which
 * this project does not depend on (same call as FloatingContactButton). Every
 * transform/opacity animation uses the native driver; the only one that cannot
 * is the field focus tint, because colour is a layout prop.
 */
const LoginScreen = () => {
  const insets = useSafeAreaInsets();
  const { name: brandName } = useBrand();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  // Which box is at fault, so the person is not left hunting for it.
  const [fieldErrors, setFieldErrors] = useState<{ username?: string; password?: string }>({});
  const [remember, setRemember] = useState(false);
  const { login, isLoading, error, clearError } = useContext(AuthContext);
  // Whatever failed on some other screen is not this form's problem.
  useEffect(() => { clearError(); }, [clearError]);
  const { t } = useLanguage();
  const navigation = useNavigation<any>();
  const reducedMotion = useReducedMotion();

  // ── Animation values ───────────────────────────────────────────────────────
  const logoIn = useRef(new Animated.Value(0)).current;
  const titleIn = useRef(new Animated.Value(0)).current;
  const pillIns = useRef(FEATURE_PILLS.map(() => new Animated.Value(0))).current;
  const cardIn = useRef(new Animated.Value(0)).current;

  const rippleA = useRef(new Animated.Value(0)).current;
  const rippleB = useRef(new Animated.Value(0)).current;
  const drift = useRef(new Animated.Value(0)).current;

  // Greeting animated as a whole string so Urdu/RTL ligatures stay intact.
  const greetIn = useRef(new Animated.Value(0)).current;
  const accentIn = useRef(new Animated.Value(0)).current;
  const subIn = useRef(new Animated.Value(0)).current;
  const sheen = useRef(new Animated.Value(0)).current;

  // Interaction
  const userFocus = useRef(new Animated.Value(0)).current;
  const passFocus = useRef(new Animated.Value(0)).current;
  const btnScale = useRef(new Animated.Value(1)).current;
  const shake = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const settled: Animated.Value[] = [
      logoIn, titleIn, ...pillIns, cardIn, greetIn, accentIn, subIn,
    ];
    if (reducedMotion) {
      settled.forEach(value => value.setValue(1));
      return;
    }

    const animation = Animated.parallel([
      Animated.stagger(80, [
        Animated.spring(logoIn, {
          toValue: 1, friction: 6, tension: 48, useNativeDriver: true,
        }),
        Animated.timing(titleIn, {
          toValue: 1, duration: 400, easing: Easing.out(Easing.cubic), useNativeDriver: true,
        }),
        ...pillIns.map(value =>
          Animated.timing(value, {
            toValue: 1, duration: 340, easing: Easing.out(Easing.cubic), useNativeDriver: true,
          }),
        ),
      ]),
      Animated.sequence([
        Animated.delay(160),
        Animated.spring(cardIn, {
          toValue: 1, friction: 9, tension: 52, useNativeDriver: true,
        }),
      ]),
      Animated.sequence([
        Animated.delay(400),
        Animated.parallel([
          Animated.spring(greetIn, {
            toValue: 1, friction: 7, tension: 58, useNativeDriver: true,
          }),
          Animated.sequence([
            Animated.delay(140),
            Animated.timing(accentIn, {
              toValue: 1, duration: 500, easing: Easing.out(Easing.cubic), useNativeDriver: true,
            }),
          ]),
          Animated.sequence([
            Animated.delay(220),
            Animated.timing(subIn, {
              toValue: 1, duration: 400, easing: Easing.out(Easing.cubic), useNativeDriver: true,
            }),
          ]),
        ]),
      ]),
    ]);

    animation.start();
    return () => animation.stop();
  }, [reducedMotion, logoIn, titleIn, pillIns, cardIn, greetIn, accentIn, subIn]);

  useEffect(() => {
    if (reducedMotion) return;

    const rippleLoop = (value: Animated.Value) =>
      Animated.loop(
        Animated.timing(value, {
          toValue: 1, duration: 2800, easing: Easing.out(Easing.quad), useNativeDriver: true,
        }),
      );

    const loopA = rippleLoop(rippleA);
    const loopB = rippleLoop(rippleB);
    const driftLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(drift, {
          toValue: 1, duration: 9000, easing: Easing.inOut(Easing.sin), useNativeDriver: true,
        }),
        Animated.timing(drift, {
          toValue: 0, duration: 9000, easing: Easing.inOut(Easing.sin), useNativeDriver: true,
        }),
      ]),
    );

    const sheenLoop = Animated.loop(
      Animated.sequence([
        Animated.delay(2600),
        Animated.timing(sheen, {
          toValue: 1, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: true,
        }),
      ]),
    );

    loopA.start();
    driftLoop.start();
    sheenLoop.start();
    const phaseOffset = setTimeout(() => loopB.start(), 1400);

    return () => {
      clearTimeout(phaseOffset);
      loopA.stop();
      loopB.stop();
      driftLoop.stop();
      sheenLoop.stop();
    };
  }, [reducedMotion, rippleA, rippleB, drift, sheen]);

  useEffect(() => {
    if (!error || reducedMotion) return;
    shake.setValue(0);
    Animated.sequence([
      Animated.timing(shake, { toValue: 1, duration: 55, useNativeDriver: true }),
      Animated.timing(shake, { toValue: -1, duration: 55, useNativeDriver: true }),
      Animated.timing(shake, { toValue: 0.5, duration: 55, useNativeDriver: true }),
      Animated.timing(shake, { toValue: 0, duration: 55, useNativeDriver: true }),
    ]).start();
  }, [error, reducedMotion, shake]);

  const animateFocus = useCallback((value: Animated.Value, toValue: number) => {
    Animated.timing(value, {
      toValue,
      duration: 180,
      easing: Easing.out(Easing.quad),
      useNativeDriver: false,
    }).start();
  }, []);

  useEffect(() => {
    let cancelled = false;
    loadRememberedCredentials()
      .then(saved => {
        if (cancelled || !saved.remember) return;
        setUsername(prev => prev || saved.username);
        setPassword(prev => prev || saved.password);
        setRemember(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleLogin = async () => {
    const missing: { username?: string; password?: string } = {};
    if (!username.trim()) missing.username = t('username_required', 'Enter your username');
    if (!password) missing.password = t('password_required', 'Enter your password');
    setFieldErrors(missing);
    if (missing.username || missing.password) return;

    try {
      await login({ username, password });
      if (remember) {
        await saveRememberedCredentials(username, password);
      } else {
        await clearRememberedCredentials();
      }
    } catch (e) {
      Alert.alert(t('login_failed', 'Login Failed'), e instanceof Error ? e.message : t('error', 'An error occurred'));
    }
  };

  // ── Derived styles ─────────────────────────────────────────────────────────
  const rippleStyle = (value: Animated.Value) => ({
    transform: [
      { scale: value.interpolate({ inputRange: [0, 1], outputRange: [1, 2.25] }) },
    ],
    opacity: value.interpolate({ inputRange: [0, 0.14, 1], outputRange: [0, 0.34, 0] }),
  });

  const fieldStyle = (value: Animated.Value) => ({
    borderColor: value.interpolate({ inputRange: [0, 1], outputRange: [colors.line, BRAND_BLUE] }),
    backgroundColor: value.interpolate({ inputRange: [0, 1], outputRange: [colors.surfaceTint, colors.white] }),
  });

  const riseStyle = (value: Animated.Value, distance: number) => ({
    opacity: value,
    transform: [
      { translateY: value.interpolate({ inputRange: [0, 1], outputRange: [distance, 0] }) },
    ],
  });

  const brandText = typeof brandName === 'string' && brandName.trim() ? brandName.trim() : 'Century Sip';
  const brandParts = brandText.split(/\s+/);
  const brandFirst = brandParts.length > 1 ? brandParts.slice(0, -1).join(' ') : brandText;
  const brandLast = brandParts.length > 1 ? brandParts[brandParts.length - 1] : '';

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={styles.root}
    >
      <StatusBar style="light" />
      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingBottom: Math.max(insets.bottom, 16) }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        bounces={false}
      >
        {/* ── Layered Deep-Ocean Brand Hero ─────────────────────────────────── */}
        <View style={[styles.hero, { paddingTop: Math.max(insets.top, 24) + 18 }]}>
          <Animated.View
            style={[
              styles.auroraOrb1,
              {
                transform: [
                  { translateY: drift.interpolate({ inputRange: [0, 1], outputRange: [0, 16] }) },
                  { translateX: drift.interpolate({ inputRange: [0, 1], outputRange: [0, -14] }) },
                ],
              },
            ]}
          />
          <Animated.View
            style={[
              styles.auroraOrb2,
              {
                transform: [
                  { translateY: drift.interpolate({ inputRange: [0, 1], outputRange: [0, -12] }) },
                  { translateX: drift.interpolate({ inputRange: [0, 1], outputRange: [0, 12] }) },
                ],
              },
            ]}
          />
          <View style={styles.auroraOrbSun} />
          <View style={styles.heroGridRing} pointerEvents="none" />

          {/* Eyebrow pill */}
          <Animated.View style={[styles.eyebrowPill, riseStyle(logoIn, 8)]}>
            <View style={styles.eyebrowDot} />
            <Text style={styles.eyebrowText}>SMART WATER DELIVERY</Text>
          </Animated.View>

          {/* Animated droplet crest */}
          <View style={styles.logoStage} pointerEvents="none">
            <Animated.View style={[styles.ripple, rippleStyle(rippleA)]} />
            <Animated.View style={[styles.ripple, rippleStyle(rippleB)]} />
            <Animated.View
              style={[
                styles.logoRing,
                {
                  opacity: logoIn,
                  transform: [
                    { scale: logoIn.interpolate({ inputRange: [0, 1], outputRange: [0.82, 1] }) },
                  ],
                },
              ]}
            >
              <View style={styles.logoInner}>
                <Ionicons name="water" size={40} color={colors.primary} />
                <View style={styles.logoSpark}>
                  <Ionicons name="sparkles" size={12} color={colors.ink} />
                </View>
              </View>
            </Animated.View>
          </View>

          <Animated.View style={[styles.titleWrap, riseStyle(titleIn, 12)]}>
            <Text style={styles.brandName}>
              {brandFirst}
              {brandLast ? <Text style={{ color: colors.sun }}> {brandLast}</Text> : null}
            </Text>
            <Text style={styles.tagline}>Pure hydration, delivered straight to your door.</Text>
          </Animated.View>

          {/* Glassmorphic capability pills */}
          <View style={styles.pills}>
            {FEATURE_PILLS.map((pill, index) => (
              <Animated.View key={pill.label} style={[styles.pill, riseStyle(pillIns[index], 10)]}>
                <Ionicons name={pill.icon} size={13} color={colors.sun} />
                <Text style={styles.pillText}>{pill.label}</Text>
              </Animated.View>
            ))}
          </View>
        </View>

        {/* ── Elevated Sign-In Sheet ────────────────────────────────────────── */}
        <Animated.View
          style={[
            styles.card,
            {
              opacity: cardIn,
              transform: [
                { translateY: cardIn.interpolate({ inputRange: [0, 1], outputRange: [40, 0] }) },
                { translateX: shake.interpolate({ inputRange: [-1, 1], outputRange: [-9, 9] }) },
              ],
            },
          ]}
        >
          <View style={styles.sheetHandle} />

          <View style={styles.cardHeaderRow}>
            <View style={{ flex: 1 }}>
              <Animated.Text
                style={[
                  styles.cardTitle,
                  {
                    opacity: greetIn,
                    transform: [
                      { translateY: greetIn.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) },
                      { scale: greetIn.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] }) },
                    ],
                  },
                ]}
              >
                {t('welcome_back', 'Welcome Back')}
              </Animated.Text>

              <View style={styles.accentTrack}>
                <Animated.View style={[styles.accentBar, { transform: [{ scaleX: accentIn }] }]}>
                  <Animated.View
                    style={[
                      styles.accentSheen,
                      {
                        transform: [
                          {
                            translateX: sheen.interpolate({
                              inputRange: [0, 1],
                              outputRange: [-ACCENT_SHEEN_W, ACCENT_W + ACCENT_SHEEN_W],
                            }),
                          },
                        ],
                        opacity: sheen.interpolate({
                          inputRange: [0, 0.15, 0.85, 1],
                          outputRange: [0, 1, 1, 0],
                        }),
                      },
                    ]}
                  />
                </Animated.View>
              </View>
            </View>

            <View style={styles.secureBadge}>
              <Ionicons name="shield-checkmark-outline" size={14} color={colors.primary} />
              <Text style={styles.secureBadgeText}>Secure Portal</Text>
            </View>
          </View>

          <Animated.Text
            style={[
              styles.cardSub,
              {
                opacity: subIn,
                transform: [
                  { translateY: subIn.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) },
                ],
              },
            ]}
          >
            {t('sign_in_continue', 'Sign in to your account')}
          </Animated.Text>

          {/* Username */}
          <Text style={styles.fieldLabel}>Username</Text>
          <Animated.View
            style={[styles.field, fieldStyle(userFocus), !!fieldErrors.username && styles.fieldInvalid]}
          >
            <View style={styles.fieldIconPill}>
              <Ionicons name="person-outline" size={18} color={BRAND_BLUE} />
            </View>
            <TextInput
              style={styles.fieldInput}
              placeholder={t('username_placeholder', 'Username')}
              placeholderTextColor={colors.muted}
              value={username}
              onChangeText={(v) => {
                setUsername(v);
                if (fieldErrors.username) setFieldErrors((e) => ({ ...e, username: undefined }));
              }}
              onFocus={() => animateFocus(userFocus, 1)}
              onBlur={() => animateFocus(userFocus, 0)}
              autoCapitalize="none"
              returnKeyType="next"
            />
          </Animated.View>
          <FieldError message={fieldErrors.username} />

          {/* Password */}
          <Text style={styles.fieldLabel}>Password</Text>
          <Animated.View
            style={[styles.field, fieldStyle(passFocus), !!fieldErrors.password && styles.fieldInvalid]}
          >
            <View style={styles.fieldIconPill}>
              <Ionicons name="lock-closed-outline" size={18} color={BRAND_BLUE} />
            </View>
            <TextInput
              style={styles.fieldInput}
              placeholder={t('password_placeholder', 'Password')}
              placeholderTextColor={colors.muted}
              value={password}
              onChangeText={(v) => {
                setPassword(v);
                if (fieldErrors.password) setFieldErrors((e) => ({ ...e, password: undefined }));
              }}
              onFocus={() => animateFocus(passFocus, 1)}
              onBlur={() => animateFocus(passFocus, 0)}
              secureTextEntry={!showPassword}
              returnKeyType="done"
              onSubmitEditing={handleLogin}
            />
            <TouchableOpacity
              onPress={() => setShowPassword(v => !v)}
              style={styles.eyeBtn}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
            >
              <Ionicons name={showPassword ? 'eye-off-outline' : 'eye-outline'} size={20} color={colors.muted} />
            </TouchableOpacity>
          </Animated.View>
          <FieldError message={fieldErrors.password} />

          {/* Remember me */}
          <TouchableOpacity
            style={styles.rememberRow}
            onPress={() => {
              const next = !remember;
              setRemember(next);
              if (!next) clearRememberedCredentials();
            }}
            activeOpacity={0.75}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: remember }}
            hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
          >
            <View style={[styles.checkbox, remember && styles.checkboxOn]}>
              {remember && <Ionicons name="checkmark" size={14} color={colors.white} />}
            </View>
            <View style={styles.rememberTextWrap}>
              <Text style={styles.rememberText}>
                {t('remember_me', 'Remember me')}
              </Text>
              <Text style={styles.rememberHint}>
                {t('remember_me_hint', 'Stay filled in after you sign out. Use only on your own device.')}
              </Text>
            </View>
          </TouchableOpacity>

          {error ? (
            <View style={styles.errorBanner}>
              <Ionicons name="alert-circle" size={18} color={colors.danger} />
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          {/* Sign in button */}
          <Animated.View style={{ transform: [{ scale: btnScale }] }}>
            <TouchableOpacity
              style={[styles.loginBtn, isLoading && styles.loginBtnDisabled]}
              onPress={handleLogin}
              onPressIn={() =>
                Animated.spring(btnScale, {
                  toValue: 0.97, friction: 7, tension: 220, useNativeDriver: true,
                }).start()
              }
              onPressOut={() =>
                Animated.spring(btnScale, {
                  toValue: 1, friction: 5, tension: 180, useNativeDriver: true,
                }).start()
              }
              disabled={isLoading}
              activeOpacity={0.9}
            >
              <View style={styles.loginBtnHighlight} pointerEvents="none" />
              {isLoading ? (
                <ActivityIndicator color={colors.white} />
              ) : (
                <View style={styles.loginBtnContent}>
                  <Text style={styles.loginBtnText}>{t('login_btn', 'Sign In')}</Text>
                  <View style={styles.loginBtnArrow}>
                    <Ionicons name="arrow-forward" size={16} color={colors.primary} />
                  </View>
                </View>
              )}
            </TouchableOpacity>
          </Animated.View>

          {IS_GOOGLE_SIGNIN_CONFIGURED && (
            <>
              <View style={styles.divider}>
                <View style={styles.dividerLine} />
                <Text style={styles.dividerOr}>OR CONTINUE WITH</Text>
                <View style={styles.dividerLine} />
              </View>

              <GoogleSignInButton
                label="Continue with Google"
                failureTitle="Google Sign-In Failed"
                style={styles.googleBtn}
                textStyle={styles.googleText}
                disabled={isLoading}
              />
            </>
          )}

          {/* Register card */}
          <TouchableOpacity
            style={styles.registerCard}
            onPress={() => navigation.navigate('Register')}
            activeOpacity={0.8}
          >
            <Text style={styles.registerText}>
              {t('no_account_signup', "Don't have an account?")}
            </Text>
            <View style={styles.registerBadge}>
              <Text style={styles.registerBadgeText}>Sign Up</Text>
              <Ionicons name="arrow-forward" size={13} color={BRAND_BLUE} />
            </View>
          </TouchableOpacity>
        </Animated.View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

export default LoginScreen;

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0A1F44' },
  scroll: { flexGrow: 1, backgroundColor: colors.surface },

  // ── Hero ──────────────────────────────────────────────────────────────────
  hero: {
    backgroundColor: '#0A1F44',
    minHeight: Math.max(SCREEN_H * 0.39, 310),
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingBottom: 52,
    overflow: 'hidden',
  },
  auroraOrb1: {
    position: 'absolute', width: 320, height: 320, borderRadius: 160,
    backgroundColor: 'rgba(31, 111, 235, 0.42)',
    top: -110, right: -90,
  },
  auroraOrb2: {
    position: 'absolute', width: 240, height: 240, borderRadius: 120,
    backgroundColor: 'rgba(56, 189, 248, 0.20)',
    bottom: -40, left: -70,
  },
  auroraOrbSun: {
    position: 'absolute', width: 130, height: 130, borderRadius: 65,
    backgroundColor: 'rgba(255, 210, 63, 0.12)',
    top: 40, left: -35,
  },
  heroGridRing: {
    position: 'absolute', width: 420, height: 420, borderRadius: 210,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.06)',
    bottom: -210,
  },
  eyebrowPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255,255,255,0.10)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.20)',
    borderRadius: radius.pill,
    paddingHorizontal: 12,
    paddingVertical: 5,
    marginBottom: 16,
  },
  eyebrowDot: {
    width: 7, height: 7, borderRadius: 3.5, backgroundColor: colors.sun,
  },
  eyebrowText: {
    fontSize: 10.5, fontWeight: '800', color: colors.white, letterSpacing: 1.2,
  },
  logoStage: {
    width: 102, height: 102,
    alignItems: 'center', justifyContent: 'center',
    marginBottom: 14,
  },
  ripple: {
    position: 'absolute',
    width: 102, height: 102, borderRadius: 51,
    borderWidth: 1.5,
    borderColor: 'rgba(185, 212, 255, 0.65)',
  },
  logoRing: {
    width: 102, height: 102, borderRadius: 51,
    backgroundColor: 'rgba(255,255,255,0.10)',
    borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.34)',
    alignItems: 'center', justifyContent: 'center',
  },
  logoInner: {
    width: 78, height: 78, borderRadius: 39,
    backgroundColor: colors.white,
    alignItems: 'center', justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.28,
    shadowRadius: 16,
    elevation: 14,
  },
  logoSpark: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.sun,
    borderWidth: 2,
    borderColor: '#0A1F44',
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleWrap: { alignItems: 'center' },
  brandName: {
    fontSize: 31, fontWeight: '900', color: colors.white,
    letterSpacing: -0.6, marginBottom: 4,
  },
  tagline: {
    fontSize: 13.5, color: 'rgba(230, 240, 255, 0.90)',
    letterSpacing: 0.2, marginBottom: 18, textAlign: 'center',
  },
  pills: {
    flexDirection: 'row', flexWrap: 'wrap', gap: 8,
    justifyContent: 'center',
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255,255,255,0.11)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.20)',
    borderRadius: radius.pill,
    paddingHorizontal: 11,
    paddingVertical: 5,
  },
  pillText: { fontSize: 11.5, color: colors.white, fontWeight: '700' },

  // ── Form card ─────────────────────────────────────────────────────────────
  card: {
    flex: 1,
    marginTop: -26,
    backgroundColor: colors.surface,
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    paddingHorizontal: 22,
    paddingTop: 12,
    paddingBottom: 32,
    ...shadow.float,
  },
  sheetHandle: {
    alignSelf: 'center',
    width: 42,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.line,
    marginBottom: 18,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  cardTitle: { fontSize: 25, fontWeight: '900', color: colors.ink, letterSpacing: -0.4 },
  secureBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primaryTint,
    borderWidth: 1,
    borderColor: colors.primarySoft,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
    marginTop: 4,
  },
  secureBadgeText: { fontSize: 11.5, fontWeight: '800', color: colors.primaryDark },
  accentTrack: { alignSelf: 'flex-start', marginTop: 8, marginBottom: 10 },
  accentBar: {
    width: ACCENT_W, height: 3.5, borderRadius: 2,
    backgroundColor: BRAND_BLUE,
    overflow: 'hidden',
    transformOrigin: 'left center',
  },
  accentSheen: {
    position: 'absolute', top: 0, bottom: 0,
    width: ACCENT_SHEEN_W,
    backgroundColor: 'rgba(255,255,255,0.9)',
  },
  cardSub: { fontSize: 14, color: colors.muted, marginBottom: 20 },

  // ── Fields ────────────────────────────────────────────────────────────────
  fieldLabel: {
    fontSize: 12.5,
    fontWeight: '800',
    color: colors.textSecondary,
    marginBottom: 6,
    marginLeft: 2,
    letterSpacing: 0.2,
  },
  field: {
    flexDirection: 'row', alignItems: 'center',
    borderWidth: 1.5, borderColor: colors.line,
    borderRadius: 16, backgroundColor: colors.surfaceTint,
    marginBottom: 14, paddingHorizontal: 8,
  },
  fieldIconPill: {
    width: 38, height: 38, borderRadius: 11,
    backgroundColor: colors.primaryTint,
    alignItems: 'center', justifyContent: 'center',
    marginRight: 8,
  },
  fieldInvalid: {
    borderColor: colors.danger,
    backgroundColor: colors.dangerBg,
  },
  fieldInput: {
    flex: 1, height: 54, fontSize: 15.5, fontWeight: '600', color: colors.ink,
    paddingRight: 8,
  },
  eyeBtn: { paddingHorizontal: 10, height: 54, justifyContent: 'center' },

  errorBanner: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    padding: 12, marginBottom: 14, borderRadius: radius.md,
    backgroundColor: colors.dangerBg, borderWidth: 1, borderColor: colors.dangerLine,
  },
  errorText: { flex: 1, color: colors.danger, fontSize: 13.5, lineHeight: 19, fontWeight: '600' },

  // ── Remember me ───────────────────────────────────────────────────────────
  rememberRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    marginBottom: 18,
    marginTop: 2,
    padding: 12,
    borderRadius: 14,
    backgroundColor: colors.surfaceTint,
    borderWidth: 1,
    borderColor: colors.lineSoft,
  },
  checkbox: {
    width: 21, height: 21, borderRadius: 6,
    borderWidth: 1.5, borderColor: colors.muted,
    backgroundColor: colors.white,
    alignItems: 'center', justifyContent: 'center',
    marginTop: 1,
  },
  checkboxOn: { backgroundColor: BRAND_BLUE, borderColor: BRAND_BLUE },
  rememberTextWrap: { flex: 1 },
  rememberText: { fontSize: 14, color: colors.ink, fontWeight: '700' },
  rememberHint: { fontSize: 12, color: colors.muted, marginTop: 2, lineHeight: 16 },

  // ── Login button ──────────────────────────────────────────────────────────
  loginBtn: {
    backgroundColor: BRAND_BLUE,
    borderRadius: 16,
    height: 56,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    shadowColor: BRAND_BLUE,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.34,
    shadowRadius: 16,
    elevation: 8,
  },
  loginBtnHighlight: {
    position: 'absolute',
    top: 0,
    left: 16,
    right: 16,
    height: 1.5,
    backgroundColor: 'rgba(255,255,255,0.35)',
  },
  loginBtnDisabled: { opacity: 0.6 },
  loginBtnContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  loginBtnText: { color: colors.white, fontSize: 16.5, fontWeight: '800', letterSpacing: 0.3 },
  loginBtnArrow: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // ── Divider ───────────────────────────────────────────────────────────────
  divider: { flexDirection: 'row', alignItems: 'center', marginVertical: 20, gap: 10 },
  dividerLine: { flex: 1, height: 1, backgroundColor: colors.lineSoft },
  dividerOr: { fontSize: 11, color: colors.muted, fontWeight: '800', letterSpacing: 0.8 },

  // ── Google ────────────────────────────────────────────────────────────────
  googleBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: 10, borderWidth: 1.5, borderColor: colors.line,
    borderRadius: 16, height: 54, backgroundColor: colors.surface,
    ...shadow.card,
  },
  googleText: { fontSize: 15.5, fontWeight: '700', color: colors.ink },

  // ── Register link ─────────────────────────────────────────────────────────
  registerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 18,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: colors.surfaceTint,
    borderWidth: 1,
    borderColor: colors.line,
  },
  registerText: { fontSize: 13.5, color: colors.textSecondary, fontWeight: '600' },
  registerBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primaryTint,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.pill,
  },
  registerBadgeText: { fontSize: 13, fontWeight: '800', color: BRAND_BLUE },
});
