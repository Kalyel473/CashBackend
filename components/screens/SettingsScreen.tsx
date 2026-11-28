import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAlert } from '../../contexts/AlertContext';
import { useAuth } from '../../contexts/AuthContext';
import { useCards } from '../../contexts/CardsContext';
import { useExpenses } from '../../contexts/ExpensesContext';
import { useOnboarding } from '../../contexts/OnboardingContext';
import { useTheme } from '../../contexts/ThemeContext';
import { ApiEmailPreferences, CashyaApi, EmailPreferencesChanges } from '../../services/api';
import { BackupService } from '../../services/backup';
import { StorageService } from '../../services/storage';
import { BORDER_RADIUS, FONTS, ThemeColors, ThemeMode } from '../../theme';
import { CreditCard } from '../../types';
import { formatCurrency } from '../../utils/formatters';

import AddCardModal from '../cards/AddCardModal';
import BottomSheetModal from '../ui/BottomSheetModal';
import ToggleRow from '../ui/ToggleRow';
import Text from '../ui/AppText';
import TextInput from '../ui/AppTextInput';
import { useLanguage } from '../../contexts/LanguageContext';
import { Language } from '../../i18n';

export interface SettingsScreenProps {
  onScroll?: (event: { nativeEvent: { contentOffset: { y: number } } }) => void;
}

const LANGUAGE_OPTIONS: { value: Language; label: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'pt', label: 'Português' },
];

export default function SettingsScreen({ onScroll }: SettingsScreenProps = {}) {
  const { locale, language, setLanguage } = useLanguage();
  const insets = useSafeAreaInsets();
  const { open: openOnboarding } = useOnboarding();
  const androidBottomInset = Platform.OS === 'android' ? insets.bottom : 0;
  const { showAlert } = useAlert();
  const { cards, removeCard } = useCards();
  const { resetExpenses } = useExpenses();
  const { resetCards } = useCards();
  const { colors, themeMode, accentColor, setThemeMode, setAccentColor, accentList } = useTheme();
  const {
    user,
    hasAccount,
    openAuth,
    logout,
    removeAccount,
    biometricAvailable,
    biometricEnabled,
    biometricLabel,
    biometricIcon,
    setBiometricEnabled,
  } = useAuth();

  const [showAddCardModal, setShowAddCardModal] = useState(false);

  const [showRestoreModal, setShowRestoreModal] = useState(false);
  const [restoreJsonInput, setRestoreJsonInput] = useState('');
  // E-mail settings belong to the signed-in user; keyed by id so another login never sees stale values.
  const userId = user?.id ?? null;
  const [emailState, setEmailState] = useState<{ userId: string; preferences: ApiEmailPreferences } | null>(null);
  const [verificationCode, setVerificationCode] = useState('');
  const [codeSentTo, setCodeSentTo] = useState<string | null>(null);
  const emailPreferences = userId && emailState?.userId === userId ? emailState.preferences : null;
  const verificationCodeSent = userId !== null && codeSentTo === userId;

  const styles = useMemo(() => createStyles(colors), [colors]);

  // The e-mail section only shows once the API answers, so offline use stays quiet.
  useEffect(() => {
    if (!userId) return;
    let active = true;

    CashyaApi.auth
      .emailPreferences()
      .then((preferences) => {
        if (active) setEmailState({ userId, preferences });
      })
      .catch((error: unknown) => {
        console.warn('Could not load email preferences:', error);
      });

    return () => {
      active = false;
    };
  }, [userId]);

  const triggerHaptic = (style: Haptics.ImpactFeedbackStyle = Haptics.ImpactFeedbackStyle.Light) => {
    if (Platform.OS !== 'web') {
      try {
        Haptics.impactAsync(style);
      } catch {}
    }
  };

  const handleSelectLanguage = (next: Language) => {
    if (next === language) return;
    if (Platform.OS !== 'web') {
      try {
        Haptics.selectionAsync();
      } catch {}
    }
    setLanguage(next);
  };

  const handleSelectThemeMode = (mode: ThemeMode) => {
    if (mode === themeMode) return;
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    setThemeMode(mode);
  };

  const handleSelectAccentColor = (colorValue: string) => {
    if (colorValue === accentColor) return;
    triggerHaptic(Haptics.ImpactFeedbackStyle.Light);
    setAccentColor(colorValue);
  };

  const handleOpenAuth = (mode: 'login' | 'register') => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    openAuth(mode);
  };

  const handleToggleBiometric = async (next: boolean) => {
    triggerHaptic();
    const ok = await setBiometricEnabled(next);
    if (next && !ok) {
      showAlert({
        title: 'Not Enabled',
        message: `We could not verify your ${biometricLabel}. Please try again.`,
        type: 'warning',
      });
    }
  };

  const handleEmailPreferenceChange = async (changes: EmailPreferencesChanges) => {
    if (!userId || !emailPreferences) return;
    triggerHaptic();
    const previous = emailPreferences;
    setEmailState({ userId, preferences: { ...previous, ...changes } });
    try {
      setEmailState({ userId, preferences: await CashyaApi.auth.updateEmailPreferences(changes) });
    } catch (error) {
      setEmailState({ userId, preferences: previous });
      showAlert({
        title: 'Could Not Save Preference',
        message: error instanceof Error ? error.message : 'Please try again.',
        type: 'danger',
      });
    }
  };

  const handleRequestEmailVerification = async () => {
    triggerHaptic();
    try {
      await CashyaApi.auth.requestEmailVerification();
      setCodeSentTo(userId);
      showAlert({
        title: 'Code Sent',
        message: `Enter the 6-digit code sent to ${user?.email}.`,
        type: 'success',
      });
    } catch (error) {
      showAlert({
        title: 'Could Not Send Code',
        message: error instanceof Error ? error.message : 'Please try again.',
        type: 'danger',
      });
    }
  };

  const handleConfirmEmailVerification = async () => {
    if (!/^\d{6}$/.test(verificationCode)) {
      showAlert({
        title: 'Invalid Code',
        message: 'Enter the 6-digit code from your email.',
        type: 'warning',
      });
      return;
    }
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    try {
      await CashyaApi.auth.confirmEmailVerification(verificationCode);
      setEmailState((current) =>
        current ? { ...current, preferences: { ...current.preferences, emailVerified: true } } : current
      );
      setVerificationCode('');
      setCodeSentTo(null);
      showAlert({
        title: 'Email Verified',
        message: 'You can now receive CASH financial emails based on your preferences.',
        type: 'success',
      });
    } catch (error) {
      showAlert({
        title: 'Could Not Verify Email',
        message: error instanceof Error ? error.message : 'Check the code and try again.',
        type: 'danger',
      });
    }
  };

  const handleLogout = () => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    showAlert({
      title: 'Log Out',
      message: 'You will be logged out. Your expenses and cards stay on this device.',
      type: 'warning',
      icon: 'log-out-outline',
      buttons: [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Log Out',
          style: 'destructive',
          onPress: () => {
            logout();
          },
        },
      ],
    });
  };

  const handleRemoveLogin = () => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    showAlert({
      title: 'Remove Login',
      message:
        'Your account will be deleted from this device and CASH will stop asking you to log in. Your expenses and cards stay on this device.',
      type: 'danger',
      icon: 'trash-outline',
      buttons: [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            const result = await removeAccount();
            if (!result.success) {
              showAlert({
                title: 'Error',
                message: result.message || 'Could not remove your account. Please try again.',
                type: 'danger',
              });
            }
          },
        },
      ],
    });
  };

  const handleRemoveCard = (card: CreditCard) => {
    showAlert({
      title: 'Remove Card',
      message: `Are you sure you want to remove the card ending in ${card.lastDigits} (${card.holderName})?`,
      type: 'danger',
      icon: 'trash-outline',
      buttons: [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            await removeCard(card.id);
          },
        },
      ],
    });
  };

  const handleExportBackup = async () => {
    const success = await BackupService.shareBackup();
    if (success) {
      showAlert({
        title: 'Backup Exported',
        message: 'Your backup file has been generated and shared successfully!',
        type: 'success',
      });
    }
  };

  const handleRestoreBackup = async () => {
    if (!restoreJsonInput.trim()) {
      showAlert({
        title: 'Warning',
        message: 'Please paste the backup JSON content to restore.',
        type: 'warning',
      });
      return;
    }

    const result = await BackupService.restoreFromJson(restoreJsonInput.trim());
    if (result.success && result.data) {
      // Written through the contexts so the restored data is also sent to the cloud when signed in.
      await resetExpenses(result.data.expenses);
      if (result.data.cards.length > 0) {
        await resetCards(result.data.cards);
      }
      setShowRestoreModal(false);
      setRestoreJsonInput('');
      showAlert({
        title: 'Restore Complete',
        message: `Successfully restored ${result.count?.expenses || 0} expenses and ${result.count?.cards || 0} cards.`,
        type: 'success',
      });
    } else {
      showAlert({
        title: 'Restore Error',
        message: result.message,
        type: 'danger',
      });
    }
  };

  const handleClearAllData = () => {
    showAlert({
      title: 'Reset All Data',
      message: 'WARNING: All expenses and cards will be permanently deleted. Do you wish to continue?',
      type: 'danger',
      icon: 'trash-outline',
      buttons: [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete All',
          style: 'destructive',
          onPress: async () => {
            await StorageService.clearAllData();
            await resetExpenses([]);
            await resetCards([]);
            showAlert({
              title: 'Complete',
              message: 'The database has been reset.',
              type: 'success',
            });
          },
        },
      ],
    });
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle={colors.statusBar} />

      <ScrollView
        contentContainerStyle={[styles.scrollContent, { paddingBottom: 110 + androidBottomInset }]}
        showsVerticalScrollIndicator={false}
        onScroll={onScroll}
        scrollEventThrottle={16}
      >
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>ACCOUNT</Text>

          <View style={styles.accountCard}>
            {user ? (
              <>
                <View style={styles.accountRow}>
                  <View style={styles.accountAvatar}>
                    <Text style={styles.accountAvatarText}>
                      {(user.name.trim().charAt(0) || '?').toUpperCase()}
                    </Text>
                  </View>
                  <View style={styles.accountInfo}>
                    <Text style={styles.accountName} numberOfLines={1}>
                      {user.name}
                    </Text>
                    <Text style={styles.accountEmail} numberOfLines={1}>
                      {user.email}
                    </Text>
                  </View>
                  <View style={styles.accountStatus}>
                    <Text style={styles.accountStatusText}>LOGGED IN</Text>
                  </View>
                </View>

                {emailPreferences && (
                  <View style={styles.emailSettings}>
                    <Text style={styles.subSectionTitle}>EMAIL</Text>
                    <ToggleRow
                      icon="notifications-outline"
                      title="Expense notifications"
                      subtitle="Weekly reminders for pending expenses"
                      value={emailPreferences.emailNotificationsEnabled}
                      onChange={(value) => handleEmailPreferenceChange({ emailNotificationsEnabled: value })}
                      style={styles.emailToggle}
                    />
                    <ToggleRow
                      icon="document-text-outline"
                      title="Monthly financial reports"
                      subtitle="A summary of your spending each month"
                      value={emailPreferences.emailReportsEnabled}
                      onChange={(value) => handleEmailPreferenceChange({ emailReportsEnabled: value })}
                      style={styles.emailToggle}
                    />
                    {!emailPreferences.emailVerified && (
                      <View style={styles.emailVerification}>
                        <Text style={styles.emailVerificationText}>
                          Verify your email before CASH sends financial information.
                        </Text>
                        {verificationCodeSent ? (
                          <>
                            <TextInput
                              style={styles.emailCodeInput}
                              value={verificationCode}
                              onChangeText={(value) => setVerificationCode(value.replace(/\D/g, '').slice(0, 6))}
                              placeholder="6-Digit Code"
                              placeholderTextColor={colors.textMuted}
                              keyboardType="number-pad"
                              maxLength={6}
                            />
                            <TouchableOpacity
                              style={styles.accountBtnSecondaryFull}
                              onPress={handleConfirmEmailVerification}
                              activeOpacity={0.8}
                            >
                              <Ionicons name="checkmark-circle-outline" size={18} color={colors.text} />
                              <Text style={styles.backupBtnSecondaryText}>Verify Email</Text>
                            </TouchableOpacity>
                            <TouchableOpacity onPress={handleRequestEmailVerification} activeOpacity={0.8}>
                              <Text style={styles.emailResendText}>Resend verification code</Text>
                            </TouchableOpacity>
                          </>
                        ) : (
                          <TouchableOpacity
                            style={styles.accountBtnSecondaryFull}
                            onPress={handleRequestEmailVerification}
                            activeOpacity={0.8}
                          >
                            <Ionicons name="mail-outline" size={18} color={colors.text} />
                            <Text style={styles.backupBtnSecondaryText}>Send Verification Code</Text>
                          </TouchableOpacity>
                        )}
                      </View>
                    )}
                  </View>
                )}

                {biometricAvailable && (
                  <ToggleRow
                    icon={biometricIcon}
                    title={`Unlock with ${biometricLabel}`}
                    subtitle="Skip typing your password when opening CASH"
                    value={biometricEnabled}
                    onChange={handleToggleBiometric}
                    style={styles.biometricToggle}
                  />
                )}

                <View style={styles.accountActions}>
                  <TouchableOpacity
                    style={styles.accountBtnSecondaryFull}
                    onPress={handleLogout}
                    activeOpacity={0.8}
                  >
                    <Ionicons name="log-out-outline" size={18} color={colors.text} />
                    <Text style={styles.backupBtnSecondaryText}>Log Out</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.accountBtnPrimaryFull}
                    onPress={handleRemoveLogin}
                    activeOpacity={0.8}
                  >
                    <Ionicons name="trash-outline" size={18} color={colors.primaryText} />
                    <Text style={styles.backupBtnPrimaryText}>Remove Login</Text>
                  </TouchableOpacity>
                </View>
              </>
            ) : (
              <>
                <View style={styles.accountIntro}>
                  <View style={styles.accountIconBadge}>
                    <Ionicons name="person-outline" size={20} color={colors.text} />
                  </View>
                  <View style={styles.accountInfo}>
                    <Text style={styles.accountName}>
                      {hasAccount ? 'You are not logged in' : 'Logging in is optional'}
                    </Text>
                    <Text style={styles.accountEmail}>
                      {hasAccount ? 'Log in to your CASH account.' : 'CASH works fully offline.'}
                    </Text>
                  </View>
                </View>

                <Text style={styles.backupCardDesc}>
                  You can use CASH with or without an account. Create one if you want to log in
                  whenever you open the app.
                </Text>

                <View style={styles.backupBtnRow}>
                  <TouchableOpacity
                    style={hasAccount ? styles.backupBtnSecondary : styles.backupBtnPrimary}
                    onPress={() => handleOpenAuth('register')}
                    activeOpacity={0.8}
                  >
                    <Ionicons
                      name="person-add-outline"
                      size={18}
                      color={hasAccount ? colors.text : colors.primaryText}
                    />
                    <Text
                      style={hasAccount ? styles.backupBtnSecondaryText : styles.backupBtnPrimaryText}
                    >
                      Create Account
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={hasAccount ? styles.backupBtnPrimary : styles.backupBtnSecondary}
                    onPress={() => handleOpenAuth('login')}
                    activeOpacity={0.8}
                  >
                    <Ionicons
                      name="log-in-outline"
                      size={18}
                      color={hasAccount ? colors.primaryText : colors.text}
                    />
                    <Text
                      style={hasAccount ? styles.backupBtnPrimaryText : styles.backupBtnSecondaryText}
                    >
                      Log In
                    </Text>
                  </TouchableOpacity>
                </View>
              </>
            )}
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>APPEARANCE</Text>

          <View style={styles.appearanceCard}>
            <Text style={styles.subSectionTitle}>THEME MODE</Text>
            <View style={styles.themeModeRow}>
              <TouchableOpacity
                style={[
                  styles.themeModeBtn,
                  themeMode === 'dark' && styles.themeModeBtnActive,
                ]}
                onPress={() => handleSelectThemeMode('dark')}
                activeOpacity={0.8}
              >
                <Ionicons
                  name="moon"
                  size={16}
                  color={themeMode === 'dark' ? colors.primaryText : colors.textSecondary}
                />
                <Text
                  style={[
                    styles.themeModeBtnText,
                    themeMode === 'dark' && styles.themeModeBtnTextActive,
                  ]}
                >
                  DARK
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.themeModeBtn,
                  themeMode === 'light' && styles.themeModeBtnActive,
                ]}
                onPress={() => handleSelectThemeMode('light')}
                activeOpacity={0.8}
              >
                <Ionicons
                  name="sunny"
                  size={16}
                  color={themeMode === 'light' ? colors.primaryText : colors.textSecondary}
                />
                <Text
                  style={[
                    styles.themeModeBtnText,
                    themeMode === 'light' && styles.themeModeBtnTextActive,
                  ]}
                >
                  LIGHT
                </Text>
              </TouchableOpacity>
            </View>

            <View style={styles.accentDivider} />
            <Text style={styles.subSectionTitle}>ACCENT COLOR</Text>
            <View style={styles.accentColorsGrid}>
              {accentList.map((item) => {
                const isSelected = accentColor.toUpperCase() === item.value.toUpperCase();
                return (
                  <TouchableOpacity
                    key={item.id}
                    style={styles.accentItem}
                    onPress={() => handleSelectAccentColor(item.value)}
                    activeOpacity={0.8}
                  >
                    <View
                      style={[
                        styles.accentCircleOuter,
                        isSelected && { borderColor: item.value },
                      ]}
                    >
                      <View
                        style={[
                          styles.accentCircle,
                          { backgroundColor: item.value },
                        ]}
                      >
                        {isSelected && (
                          <Ionicons
                            name="checkmark"
                            size={16}
                            color={item.contrastText}
                          />
                        )}
                      </View>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>LANGUAGE</Text>

          <View style={styles.appearanceCard}>
            <View style={styles.themeModeRow}>
              {LANGUAGE_OPTIONS.map((option) => {
                const isActive = language === option.value;
                return (
                  <TouchableOpacity
                    key={option.value}
                    style={[styles.themeModeBtn, isActive && styles.themeModeBtnActive]}
                    onPress={() => handleSelectLanguage(option.value)}
                    activeOpacity={0.8}
                  >
                    <Ionicons
                      name="language-outline"
                      size={16}
                      color={isActive ? colors.primaryText : colors.textSecondary}
                    />
                    <Text
                      style={[styles.themeModeBtnText, isActive && styles.themeModeBtnTextActive]}
                    >
                      {option.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        </View>

        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>MY CARDS</Text>
            <TouchableOpacity
              style={styles.actionBtnSmall}
              onPress={() => setShowAddCardModal(true)}
            >
              <Ionicons name="add" size={16} color={colors.text} />
              <Text style={styles.actionBtnSmallText}>New Card</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.cardsList}>
            {cards.length === 0 ? (
              <View style={styles.emptyCardsContainer}>
                <Ionicons name="card-outline" size={32} color={colors.textMuted} />
                <Text style={styles.emptyCardsText}>No cards registered yet</Text>
              </View>
            ) : (
              cards.map((card) => (
                <View key={card.id} style={styles.cardItem}>
                  <View style={styles.cardInfoLeft}>
                    <View style={styles.cardBrandBadge}>
                      <Text style={styles.cardBrandText}>{card.brand.toUpperCase()}</Text>
                    </View>
                    <View>
                      <Text style={styles.cardDigits}>•••• {card.lastDigits}</Text>
                      <Text style={styles.cardHolder}>
                        {card.holderName} • {card.type}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.cardInfoRight}>
                    <Text style={styles.cardLimit}>{formatCurrency(card.limit, '$', locale)}</Text>
                    <TouchableOpacity
                      onPress={() => handleRemoveCard(card)}
                      style={styles.cardDeleteBtn}
                    >
                      <Ionicons name="trash-outline" size={16} color={colors.error} />
                    </TouchableOpacity>
                  </View>
                </View>
              ))
            )}
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>BACKUP & RESTORE</Text>

          <View style={styles.backupCard}>
            <Text style={styles.backupCardDesc}>
              Your data never leaves your device without your action. Periodically export a backup copy
              to WhatsApp, Google Drive, or Files.
            </Text>

            <View style={styles.backupBtnRow}>
              <TouchableOpacity
                style={styles.backupBtnPrimary}
                onPress={handleExportBackup}
                activeOpacity={0.8}
              >
                <Ionicons name="share-outline" size={18} color={colors.primaryText} />
                <Text style={styles.backupBtnPrimaryText}>Export Backup</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.backupBtnSecondary}
                onPress={() => setShowRestoreModal(true)}
                activeOpacity={0.8}
              >
                <Ionicons name="download-outline" size={18} color={colors.text} />
                <Text style={styles.backupBtnSecondaryText}>Restore</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>HELP</Text>

          <TouchableOpacity
            style={styles.helpButton}
            onPress={openOnboarding}
            activeOpacity={0.8}
          >
            <Ionicons name="book-outline" size={18} color={colors.text} />
            <Text style={styles.helpButtonText}>Replay Tutorial</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.section}>
          <TouchableOpacity
            style={styles.dangerButton}
            onPress={handleClearAllData}
            activeOpacity={0.8}
          >
            <Ionicons name="alert-circle-outline" size={18} color={colors.error} />
            <Text style={styles.dangerButtonText}>Reset Database</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.aboutSection}>
          <Text style={styles.aboutTitle}>cash</Text>
          <Text style={styles.aboutVersion}>Version 0.7</Text>
        </View>
      </ScrollView>

      <AddCardModal
        visible={showAddCardModal}
        onClose={() => setShowAddCardModal(false)}
      />

      <BottomSheetModal
        visible={showRestoreModal}
        onClose={() => setShowRestoreModal(false)}
        title="Restore Backup"
      >
        <Text style={styles.restoreDesc}>
          Paste below the exported CASH JSON backup to restore your transactions and cards.
        </Text>

        <TextInput
          style={styles.restoreTextArea}
          placeholder='Paste JSON here: {"version":"1.0.0", "expenses": [...]}'
          placeholderTextColor={colors.textMuted}
          value={restoreJsonInput}
          onChangeText={setRestoreJsonInput}
          multiline
          numberOfLines={8}
        />

        <TouchableOpacity
          style={styles.modalSaveButton}
          onPress={handleRestoreBackup}
          activeOpacity={0.85}
        >
          <Text style={styles.modalSaveButtonText}>Validate & Restore</Text>
        </TouchableOpacity>
      </BottomSheetModal>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background,
    },
    scrollContent: {
      paddingHorizontal: 20,
      paddingBottom: 110,
    },
    section: {
      marginBottom: 24,
    },
    sectionHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 12,
    },
    sectionTitle: {
      fontFamily: FONTS.ndotCaps || FONTS.system,
      fontSize: 11,
      color: colors.textSecondary,
      letterSpacing: 1,
      marginBottom: 12,
    },
    subSectionTitle: {
      fontFamily: FONTS.ndotCaps || FONTS.system,
      fontSize: 10,
      color: colors.textSecondary,
      letterSpacing: 0.8,
      marginBottom: 10,
    },
    accountCard: {
      backgroundColor: colors.cardBackground,
      borderRadius: BORDER_RADIUS.lg,
      padding: 16,
      borderWidth: 1,
      borderColor: colors.border,
    },
    accountRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      marginBottom: 16,
    },
    accountIntro: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      marginBottom: 14,
    },
    accountAvatar: {
      width: 44,
      height: 44,
      borderRadius: BORDER_RADIUS.full,
      backgroundColor: colors.primary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    accountAvatarText: {
      fontFamily: FONTS.ndot || FONTS.system,
      fontSize: 20,
      color: colors.primaryText,
      letterSpacing: 1,
    },
    accountIconBadge: {
      width: 44,
      height: 44,
      borderRadius: BORDER_RADIUS.full,
      backgroundColor: colors.cardBackgroundLight,
      borderWidth: 1,
      borderColor: colors.borderLight,
      alignItems: 'center',
      justifyContent: 'center',
    },
    accountInfo: {
      flex: 1,
    },
    accountName: {
      fontFamily: FONTS.medium,
      fontSize: 14,
      color: colors.text,
    },
    accountEmail: {
      fontFamily: FONTS.regular,
      fontSize: 12,
      color: colors.textSecondary,
      marginTop: 2,
    },
    accountStatus: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    accountStatusText: {
      fontFamily: FONTS.ndotCaps || FONTS.system,
      fontSize: 10,
      color: colors.textSecondary,
      letterSpacing: 1,
    },
    accountBtnSecondaryFull: {
      flexDirection: 'row',
      justifyContent: 'center',
      alignItems: 'center',
      backgroundColor: colors.cardBackgroundLight,
      paddingVertical: 12,
      borderRadius: BORDER_RADIUS.lg,
      borderWidth: 1,
      borderColor: colors.borderLight,
      gap: 6,
    },
    biometricToggle: {
      backgroundColor: 'transparent',
      borderWidth: 0,
      borderRadius: 0,
      paddingHorizontal: 0,
      paddingVertical: 0,
      marginBottom: 16,
    },
    emailSettings: {
      borderTopWidth: 1,
      borderTopColor: colors.borderLight,
      paddingTop: 14,
      gap: 10,
      marginBottom: 16,
    },
    emailToggle: {
      backgroundColor: 'transparent',
      borderWidth: 0,
      borderRadius: 0,
      paddingHorizontal: 0,
      paddingVertical: 0,
    },
    emailVerification: {
      gap: 8,
      marginTop: 4,
    },
    emailVerificationText: {
      fontFamily: FONTS.regular,
      fontSize: 12,
      lineHeight: 18,
      color: colors.textSecondary,
    },
    emailCodeInput: {
      backgroundColor: colors.inputBackground,
      borderRadius: BORDER_RADIUS.md,
      paddingHorizontal: 12,
      paddingVertical: 10,
      color: colors.text,
      fontSize: 14,
      borderWidth: 1,
      borderColor: colors.border,
      fontFamily: FONTS.regular,
      letterSpacing: 4,
    },
    emailResendText: {
      color: colors.primary,
      fontFamily: FONTS.medium,
      fontSize: 12,
      textAlign: 'center',
      paddingVertical: 6,
    },
    accountActions: {
      gap: 10,
    },
    accountBtnPrimaryFull: {
      flexDirection: 'row',
      justifyContent: 'center',
      alignItems: 'center',
      backgroundColor: colors.primary,
      paddingVertical: 12,
      borderRadius: BORDER_RADIUS.lg,
      gap: 6,
    },
    appearanceCard: {
      backgroundColor: colors.cardBackground,
      borderRadius: BORDER_RADIUS.lg,
      padding: 16,
      borderWidth: 1,
      borderColor: colors.border,
    },
    themeModeRow: {
      flexDirection: 'row',
      gap: 10,
    },
    themeModeBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: 12,
      borderRadius: BORDER_RADIUS.md,
      backgroundColor: colors.cardBackgroundLight,
      borderWidth: 1,
      borderColor: colors.borderLight,
      gap: 8,
    },
    themeModeBtnActive: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    themeModeBtnText: {
      fontFamily: FONTS.bold,
      fontSize: 12,
      color: colors.textSecondary,
      letterSpacing: 0.5,
    },
    themeModeBtnTextActive: {
      color: colors.primaryText,
    },
    accentDivider: {
      height: 1,
      backgroundColor: colors.border,
      marginVertical: 16,
    },
    accentColorsGrid: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingVertical: 4,
    },
    accentItem: {
      alignItems: 'center',
      justifyContent: 'center',
    },
    accentCircleOuter: {
      width: 44,
      height: 44,
      borderRadius: 22,
      borderWidth: 2,
      borderColor: 'transparent',
      justifyContent: 'center',
      alignItems: 'center',
    },
    accentCircle: {
      width: 34,
      height: 34,
      borderRadius: 17,
      justifyContent: 'center',
      alignItems: 'center',
      borderWidth: 1,
      borderColor: colors.borderLight,
    },
    actionBtnSmall: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.cardBackgroundLight,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: BORDER_RADIUS.full,
      borderWidth: 1,
      borderColor: colors.borderLight,
      gap: 4,
    },
    actionBtnSmallText: {
      fontFamily: FONTS.medium,
      fontSize: 11,
      color: colors.text,
      fontWeight: '600',
    },
    cardsList: {
      gap: 10,
    },
    emptyCardsContainer: {
      paddingVertical: 24,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.cardBackground,
      borderRadius: BORDER_RADIUS.lg,
      borderWidth: 1,
      borderColor: colors.border,
      borderStyle: 'dashed',
      gap: 8,
    },
    emptyCardsText: {
      fontFamily: FONTS.regular,
      color: colors.textSecondary,
      fontSize: 13,
    },
    cardItem: {
      backgroundColor: colors.cardBackground,
      borderRadius: BORDER_RADIUS.lg,
      padding: 14,
      borderWidth: 1,
      borderColor: colors.border,
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    cardInfoLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    cardBrandBadge: {
      backgroundColor: colors.cardBackgroundLight,
      paddingHorizontal: 8,
      paddingVertical: 5,
      borderRadius: BORDER_RADIUS.xs,
      borderWidth: 1,
      borderColor: colors.borderLight,
    },
    cardBrandText: {
      fontFamily: FONTS.bold,
      fontSize: 10,
      fontWeight: '700',
      color: colors.text,
    },
    cardDigits: {
      fontFamily: FONTS.ndot || FONTS.system,
      fontSize: 15,
      color: colors.text,
      letterSpacing: 1,
    },
    cardHolder: {
      fontFamily: FONTS.regular,
      fontSize: 11,
      color: colors.textSecondary,
      marginTop: 2,
    },
    cardInfoRight: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    cardLimit: {
      fontFamily: FONTS.ndot || FONTS.system,
      fontSize: 14,
      color: colors.text,
    },
    cardDeleteBtn: {
      padding: 6,
    },
    backupCard: {
      backgroundColor: colors.cardBackground,
      borderRadius: BORDER_RADIUS.lg,
      padding: 16,
      borderWidth: 1,
      borderColor: colors.border,
    },
    backupCardDesc: {
      fontFamily: FONTS.regular,
      fontSize: 12,
      color: colors.textSecondary,
      lineHeight: 18,
      marginBottom: 14,
    },
    backupBtnRow: {
      flexDirection: 'row',
      gap: 10,
    },
    backupBtnPrimary: {
      flex: 1,
      flexDirection: 'row',
      justifyContent: 'center',
      alignItems: 'center',
      backgroundColor: colors.primary,
      paddingVertical: 12,
      borderRadius: BORDER_RADIUS.lg,
      gap: 6,
    },
    backupBtnPrimaryText: {
      fontFamily: FONTS.medium,
      color: colors.primaryText,
      fontWeight: '600',
      fontSize: 13,
    },
    backupBtnSecondary: {
      flex: 1,
      flexDirection: 'row',
      justifyContent: 'center',
      alignItems: 'center',
      backgroundColor: colors.cardBackgroundLight,
      paddingVertical: 12,
      borderRadius: BORDER_RADIUS.lg,
      borderWidth: 1,
      borderColor: colors.borderLight,
      gap: 6,
    },
    backupBtnSecondaryText: {
      fontFamily: FONTS.medium,
      color: colors.text,
      fontWeight: '600',
      fontSize: 13,
    },
    helpButton: {
      flexDirection: 'row',
      justifyContent: 'center',
      alignItems: 'center',
      backgroundColor: colors.cardBackgroundLight,
      paddingVertical: 12,
      borderRadius: BORDER_RADIUS.lg,
      borderWidth: 1,
      borderColor: colors.borderLight,
      gap: 8,
    },
    helpButtonText: {
      fontFamily: FONTS.medium,
      color: colors.text,
      fontSize: 13,
    },
    dangerButton: {
      flexDirection: 'row',
      justifyContent: 'center',
      alignItems: 'center',
      paddingVertical: 12,
      borderRadius: BORDER_RADIUS.lg,
      borderWidth: 1,
      borderColor: colors.error,
      backgroundColor: colors.cardBackground,
      gap: 8,
    },
    dangerButtonText: {
      fontFamily: FONTS.bold,
      color: colors.error,
      fontSize: 13,
      fontWeight: '600',
    },
    aboutSection: {
      alignItems: 'center',
      marginTop: 10,
      marginBottom: 20,
    },
    aboutTitle: {
      fontFamily: FONTS.ndot || FONTS.system,
      fontSize: 20,
      color: colors.text,
      letterSpacing: 2,
      marginBottom: 4,
    },
    aboutVersion: {
      fontFamily: FONTS.regular,
      fontSize: 11,
      color: colors.textSecondary,
    },
    modalSaveButton: {
      backgroundColor: colors.primary,
      paddingVertical: 14,
      borderRadius: BORDER_RADIUS.md,
      alignItems: 'center',
      marginTop: 24,
      marginBottom: 20,
    },
    modalSaveButtonText: {
      fontFamily: FONTS.bold,
      color: colors.primaryText,
      fontWeight: '700',
      fontSize: 15,
    },
    restoreDesc: {
      fontFamily: FONTS.regular,
      fontSize: 12,
      color: colors.textSecondary,
      marginBottom: 12,
      lineHeight: 18,
    },
    restoreTextArea: {
      backgroundColor: colors.inputBackground,
      borderRadius: BORDER_RADIUS.md,
      padding: 12,
      color: colors.text,
      fontSize: 12,
      height: 140,
      textAlignVertical: 'top',
      borderWidth: 1,
      borderColor: colors.border,
      fontFamily: FONTS.regular,
    },
  });
}