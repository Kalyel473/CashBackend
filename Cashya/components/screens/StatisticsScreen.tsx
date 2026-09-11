import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useEffect, useMemo, useState } from 'react';
import {
    Dimensions,
  ActivityIndicator,
    ScrollView,
    StatusBar,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';
import { api, ApiStatistics, SavingsRecommendations, SpendingAnalysis, SpendingPrediction, getApiToken } from '../../api';
import { useExpenses } from '../../contexts/ExpensesContext';
import { COLORS, FONTS } from '../../theme';

const { height } = Dimensions.get('window');

interface StatisticsScreenProps {
  onClose: () => void;
}

export default function StatisticsScreen({ onClose }: StatisticsScreenProps) {
  const { expenses } = useExpenses();
  const [analysis, setAnalysis] = useState<SpendingAnalysis | null>(null);
  const [prediction, setPrediction] = useState<SpendingPrediction | null>(null);
  const [recommendations, setRecommendations] = useState<SavingsRecommendations | null>(null);
  const [remoteStatistics, setRemoteStatistics] = useState<ApiStatistics | null>(null);
  const [aiLoading, setAiLoading] = useState(true);
  const [aiError, setAiError] = useState<string | null>(null);

  const loadAiInsights = async () => {
    setAiLoading(true);
    setAiError(null);
    try {
      const token = await getApiToken();
      const [analysisResult, predictionResult, recommendationsResult, statisticsResult] = await Promise.all([
        api.analyzeSpending(token),
        api.predictSpending(token),
        api.getSavingsRecommendations(token),
        api.getStatistics(token),
      ]);
      setAnalysis(analysisResult);
      setPrediction(predictionResult);
      setRecommendations(recommendationsResult);
      setRemoteStatistics(statisticsResult);
    } catch (error) {
      console.error('Error loading AI insights:', error);
      setAiError('Unable to load personalized insights right now.');
    } finally {
      setAiLoading(false);
    }
  };

  useEffect(() => {
    loadAiInsights();
  }, []);

  const localStats = useMemo(() => {
    const total = expenses.reduce((acc, e) => acc + e.amount, 0);
    const paid = expenses.filter(e => e.paid).reduce((acc, e) => acc + e.amount, 0);
    const pending = total - paid;
    
    // Group by person
    const byPerson: { [key: string]: { total: number; pending: number; count: number } } = {};
    expenses.forEach(expense => {
      if (!byPerson[expense.person]) {
        byPerson[expense.person] = { total: 0, pending: 0, count: 0 };
      }
      byPerson[expense.person].total += expense.amount;
      byPerson[expense.person].count += 1;
      if (!expense.paid) {
        byPerson[expense.person].pending += expense.amount;
      }
    });

    // Group by tag
    const byTag: { [key: string]: { total: number; count: number } } = {};
    expenses.forEach(expense => {
      expense.tags.forEach(tag => {
        if (!byTag[tag]) {
          byTag[tag] = { total: 0, count: 0 };
        }
        byTag[tag].total += expense.amount;
        byTag[tag].count += 1;
      });
    });

    // Monthly trend
    const byMonth: { [key: string]: number } = {};
    expenses.forEach(expense => {
      const monthKey = expense.date.toLocaleDateString('en-US', { 
        year: 'numeric', 
        month: 'short' 
      });
      byMonth[monthKey] = (byMonth[monthKey] || 0) + expense.amount;
    });

    return {
      total,
      paid,
      pending,
      count: expenses.length,
      byPerson: Object.entries(byPerson)
        .map(([name, data]) => ({ name, ...data }))
        .sort((a, b) => b.total - a.total),
      byTag: Object.entries(byTag)
        .map(([name, data]) => ({ name, ...data }))
        .sort((a, b) => b.total - a.total),
      byMonth: Object.entries(byMonth)
        .map(([month, total]) => ({ month, total }))
        .reverse()
        .slice(0, 6),
      averageExpense: total / (expenses.length || 1),
    };
  }, [expenses]);

  const stats = remoteStatistics
    ? {
        total: remoteStatistics.summary.total,
        paid: remoteStatistics.summary.paid,
        pending: remoteStatistics.summary.pending,
        count: remoteStatistics.summary.count,
        byPerson: remoteStatistics.by_person,
        byTag: remoteStatistics.by_tag,
        byMonth: remoteStatistics.by_month.map((item) => ({ month: item.month, total: item.total })),
        averageExpense: remoteStatistics.summary.average,
      }
    : localStats;

  const getPercentage = (value: number, total: number) => {
    return total > 0 ? ((value / total) * 100).toFixed(1) : '0';
  };

  const formatAmount = (value: number) => `$${value.toFixed(2)}`;

  const trendLabels: Record<SpendingPrediction['trend'], string> = {
    increasing: 'Spending is trending up',
    decreasing: 'Spending is trending down',
    stable: 'Spending is stable',
    unknown: 'Not enough history for a trend',
  };
  const trendLabel = trendLabels[prediction?.trend || 'unknown'];

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.backgroundGradientStart} />
      
      <LinearGradient
        colors={[COLORS.backgroundGradientStart, COLORS.backgroundGradientEnd]}
        style={styles.gradient}
      />
      
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={onClose} style={styles.closeButton}>
          <Ionicons name="close" size={28} color={COLORS.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Statistics</Text>
        <View style={styles.placeholder} />
      </View>

      <ScrollView 
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Overview Cards */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Overview</Text>
          <View style={styles.cardsRow}>
            <View style={[styles.statCard, styles.cardPrimary]}>
              <Text style={styles.statLabel}>Total</Text>
              <Text style={styles.statValue}>${stats.total.toFixed(2)}</Text>
              <Text style={styles.statSubtext}>{stats.count} expenses</Text>
            </View>
            <View style={[styles.statCard, styles.cardGreen]}>
              <Text style={styles.statLabel}>Paid</Text>
              <Text style={styles.statValue}>${stats.paid.toFixed(2)}</Text>
              <Text style={styles.statSubtext}>{getPercentage(stats.paid, stats.total)}%</Text>
            </View>
          </View>
          <View style={styles.cardsRow}>
            <View style={[styles.statCard, styles.cardOrange]}>
              <Text style={styles.statLabel}>Pending</Text>
              <Text style={styles.statValue}>${stats.pending.toFixed(2)}</Text>
              <Text style={styles.statSubtext}>{getPercentage(stats.pending, stats.total)}%</Text>
            </View>
            <View style={[styles.statCard, styles.cardBlue]}>
              <Text style={styles.statLabel}>Average</Text>
              <Text style={styles.statValue}>${stats.averageExpense.toFixed(2)}</Text>
              <Text style={styles.statSubtext}>per expense</Text>
            </View>
          </View>
        </View>

        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <View>
              <Text style={styles.sectionTitle}>Smart insights</Text>
              <Text style={styles.sectionSubtitle}>Personalized from your transaction history</Text>
            </View>
            <TouchableOpacity onPress={loadAiInsights} style={styles.refreshButton} disabled={aiLoading}>
              <Ionicons name="refresh" size={20} color={COLORS.text} />
            </TouchableOpacity>
          </View>

          {aiLoading ? (
            <View style={styles.aiState}>
              <ActivityIndicator color={COLORS.primary} />
              <Text style={styles.emptyText}>Analyzing your spending...</Text>
            </View>
          ) : aiError ? (
            <View style={styles.aiState}>
              <Ionicons name="cloud-offline-outline" size={28} color={COLORS.warning} />
              <Text style={styles.emptyText}>{aiError}</Text>
              <TouchableOpacity onPress={loadAiInsights} style={styles.retryButton}>
                <Text style={styles.retryButtonText}>Try again</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <>
              <View style={styles.aiCard}>
                <View style={styles.aiCardHeader}>
                  <Ionicons name="sparkles-outline" size={22} color={COLORS.primary} />
                  <Text style={styles.aiCardTitle}>What stands out</Text>
                </View>
                {analysis?.status === 'insufficient_data' ? (
                  <Text style={styles.aiBody}>{analysis.message}</Text>
                ) : (
                  analysis?.insights.map((insight) => (
                    <View key={insight} style={styles.insightRow}>
                      <View style={styles.insightDot} />
                      <Text style={styles.aiBody}>{insight}</Text>
                    </View>
                  ))
                )}
                {!!analysis?.alerts.length && (
                  <View style={styles.alertBox}>
                    <Ionicons name="warning-outline" size={18} color={COLORS.warning} />
                    <View style={styles.alertContent}>
                      <Text style={styles.alertTitle}>Review unusual expenses</Text>
                      {analysis.alerts.map((alert) => (
                        <Text key={`${alert.description}-${alert.amount}`} style={styles.alertText}>
                          {alert.description}: {formatAmount(alert.amount)}
                        </Text>
                      ))}
                    </View>
                  </View>
                )}
              </View>

              <View style={styles.cardsRow}>
                <View style={[styles.aiMetricCard, styles.cardBlue]}>
                  <Text style={styles.statLabel}>Next month</Text>
                  <Text style={styles.statValue}>{formatAmount(prediction?.next_month_prediction || 0)}</Text>
                  <Text style={styles.statSubtext}>{prediction?.confidence || 0}% confidence</Text>
                </View>
                <View style={[styles.aiMetricCard, styles.cardOrange]}>
                  <Text style={styles.statLabel}>Trend</Text>
                  <Text style={styles.trendLabel}>{trendLabel}</Text>
                  <Text style={styles.statSubtext}>{prediction?.months_used || 0} months analyzed</Text>
                </View>
              </View>

              <View style={styles.aiCard}>
                <View style={styles.aiCardHeader}>
                  <Ionicons name="leaf-outline" size={22} color={COLORS.success} />
                  <Text style={styles.aiCardTitle}>Ways to save</Text>
                </View>
                {recommendations?.status === 'insufficient_data' || !recommendations?.recommendations.length ? (
                  <Text style={styles.aiBody}>Add transactions with tags to receive saving suggestions.</Text>
                ) : (
                  <>
                    <Text style={styles.savingTotal}>
                      Potential monthly saving: {formatAmount(recommendations.potential_monthly_saving)}
                    </Text>
                    {recommendations.recommendations.map((recommendation) => (
                      <View key={recommendation.category} style={styles.recommendationRow}>
                        <View style={styles.recommendationCopy}>
                          <Text style={styles.recommendationTitle}>{recommendation.category}</Text>
                          <Text style={styles.aiBody}>{recommendation.message}</Text>
                        </View>
                        <Text style={styles.recommendationAmount}>
                          {formatAmount(recommendation.estimated_monthly_saving)}
                        </Text>
                      </View>
                    ))}
                  </>
                )}
              </View>
            </>
          )}
        </View>

        {/* By Person */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>By Person</Text>
          {stats.byPerson.length === 0 ? (
            <Text style={styles.emptyText}>No data yet</Text>
          ) : (
            stats.byPerson.map((item, index) => (
              <View key={index} style={styles.listItem}>
                <View style={styles.listItemLeft}>
                  <Text style={styles.listItemName}>{item.name}</Text>
                  <Text style={styles.listItemSubtext}>
                    {item.count} expense{item.count !== 1 ? 's' : ''}
                  </Text>
                </View>
                <View style={styles.listItemRight}>
                  <Text style={styles.listItemTotal}>${item.total.toFixed(2)}</Text>
                  {item.pending > 0 && (
                    <Text style={styles.listItemPending}>
                      ${item.pending.toFixed(2)} pending
                    </Text>
                  )}
                </View>
              </View>
            ))
          )}
        </View>

        {/* By Tag */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>By Category</Text>
          {stats.byTag.length === 0 ? (
            <Text style={styles.emptyText}>No tags used yet</Text>
          ) : (
            stats.byTag.map((item, index) => (
              <View key={index} style={styles.listItem}>
                <View style={styles.listItemLeft}>
                  <View style={styles.tagBadge}>
                    <Text style={styles.tagBadgeText}>{item.name}</Text>
                  </View>
                  <Text style={styles.listItemSubtext}>
                    {item.count} expense{item.count !== 1 ? 's' : ''}
                  </Text>
                </View>
                <View style={styles.listItemRight}>
                  <Text style={styles.listItemTotal}>${item.total.toFixed(2)}</Text>
                  <Text style={styles.listItemPercent}>
                    {getPercentage(item.total, stats.total)}%
                  </Text>
                </View>
              </View>
            ))
          )}
        </View>

        {/* Monthly Trend */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Last 6 Months</Text>
          {stats.byMonth.length === 0 ? (
            <Text style={styles.emptyText}>No data yet</Text>
          ) : (
            stats.byMonth.map((item, index) => (
              <View key={index} style={styles.trendItem}>
                <Text style={styles.trendMonth}>{item.month}</Text>
                <View style={styles.trendBarContainer}>
                  <View 
                    style={[
                      styles.trendBar,
                      { width: `${getPercentage(item.total, stats.byMonth[0].total)}%` as `${number}%` }
                    ]}
                  />
                </View>
                <Text style={styles.trendValue}>${item.total.toFixed(2)}</Text>
              </View>
            ))
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  gradient: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    height: height,
  },
  header: {
    paddingTop: 60,
    paddingBottom: 20,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  closeButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 20,
    fontFamily: FONTS.system,
    fontWeight: '600',
    color: COLORS.text,
  },
  placeholder: {
    width: 40,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: 20,
  },
  section: {
    marginBottom: 30,
  },
  sectionTitle: {
    fontSize: 18,
    fontFamily: FONTS.system,
    fontWeight: 'bold',
    color: COLORS.text,
    marginBottom: 15,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 15,
  },
  sectionSubtitle: {
    fontSize: 12,
    color: COLORS.textSecondary,
    fontFamily: FONTS.system,
    marginTop: -8,
  },
  refreshButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: COLORS.cardBackground,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  aiState: {
    alignItems: 'center',
    backgroundColor: COLORS.cardBackground,
    borderRadius: 12,
    padding: 20,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  aiCard: {
    backgroundColor: COLORS.cardBackground,
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 10,
  },
  aiCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  aiCardTitle: {
    fontSize: 16,
    fontFamily: FONTS.system,
    fontWeight: '700',
    color: COLORS.text,
  },
  aiBody: {
    flex: 1,
    fontSize: 13,
    lineHeight: 19,
    color: COLORS.textSecondary,
    fontFamily: FONTS.system,
  },
  insightRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginBottom: 8,
  },
  insightDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: COLORS.primary,
    marginTop: 6,
  },
  alertBox: {
    flexDirection: 'row',
    gap: 10,
    backgroundColor: '#3a2b1b',
    borderRadius: 8,
    padding: 12,
    marginTop: 6,
  },
  alertContent: {
    flex: 1,
  },
  alertTitle: {
    color: COLORS.warning,
    fontSize: 13,
    fontFamily: FONTS.system,
    fontWeight: '700',
    marginBottom: 4,
  },
  alertText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontFamily: FONTS.system,
    marginTop: 2,
  },
  aiMetricCard: {
    flex: 1,
    backgroundColor: COLORS.cardBackground,
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
    minHeight: 105,
  },
  trendLabel: {
    color: COLORS.text,
    fontSize: 14,
    lineHeight: 19,
    fontFamily: FONTS.system,
    fontWeight: '700',
    marginBottom: 2,
  },
  savingTotal: {
    color: COLORS.success,
    fontSize: 14,
    fontFamily: FONTS.system,
    fontWeight: '700',
    marginBottom: 12,
  },
  recommendationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingVertical: 10,
    gap: 10,
  },
  recommendationCopy: {
    flex: 1,
  },
  recommendationTitle: {
    color: COLORS.text,
    fontSize: 14,
    fontFamily: FONTS.system,
    fontWeight: '700',
    marginBottom: 2,
  },
  recommendationAmount: {
    color: COLORS.success,
    fontSize: 14,
    fontFamily: FONTS.system,
    fontWeight: '700',
  },
  retryButton: {
    backgroundColor: COLORS.primary,
    borderRadius: 8,
    paddingHorizontal: 16,
    paddingVertical: 9,
  },
  retryButtonText: {
    color: COLORS.text,
    fontSize: 13,
    fontFamily: FONTS.system,
    fontWeight: '700',
  },
  cardsRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 10,
  },
  statCard: {
    flex: 1,
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
  },
  cardPrimary: {
    backgroundColor: COLORS.cardBackground,
    borderColor: COLORS.primary,
  },
  cardGreen: {
    backgroundColor: COLORS.cardBackground,
    borderColor: COLORS.success,
  },
  cardOrange: {
    backgroundColor: COLORS.cardBackground,
    borderColor: COLORS.warning,
  },
  cardBlue: {
    backgroundColor: COLORS.cardBackground,
    borderColor: '#2196f3',
  },
  statLabel: {
    fontSize: 12,
    color: COLORS.textSecondary,
    marginBottom: 4,
    fontFamily: FONTS.system,
  },
  statValue: {
    fontSize: 20,
    fontFamily: FONTS.system,
    fontWeight: 'bold',
    color: COLORS.text,
    marginBottom: 2,
  },
  statSubtext: {
    fontSize: 11,
    color: COLORS.textSecondary,
    fontFamily: FONTS.system,
  },
  listItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: COLORS.cardBackground,
    padding: 16,
    borderRadius: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  listItemLeft: {
    flex: 1,
  },
  listItemName: {
    fontSize: 16,
    fontFamily: FONTS.system,
    fontWeight: '600',
    color: COLORS.text,
    marginBottom: 4,
  },
  listItemSubtext: {
    fontSize: 13,
    color: COLORS.textSecondary,
    fontFamily: FONTS.system,
  },
  listItemRight: {
    alignItems: 'flex-end',
  },
  listItemTotal: {
    fontSize: 16,
    fontFamily: FONTS.system,
    fontWeight: 'bold',
    color: COLORS.text,
    marginBottom: 2,
  },
  listItemPending: {
    fontSize: 12,
    color: COLORS.warning,
    fontFamily: FONTS.system,
  },
  listItemPercent: {
    fontSize: 12,
    color: COLORS.textSecondary,
    fontFamily: FONTS.system,
  },
  tagBadge: {
    backgroundColor: COLORS.border,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    alignSelf: 'flex-start',
    marginBottom: 4,
  },
  tagBadgeText: {
    fontSize: 13,
    color: COLORS.text,
    fontFamily: FONTS.system,
    fontWeight: '600',
  },
  emptyText: {
    fontSize: 14,
    color: COLORS.textSecondary,
    fontFamily: FONTS.system,
    textAlign: 'center',
    paddingVertical: 20,
  },
  trendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
    gap: 10,
  },
  trendMonth: {
    fontSize: 13,
    fontFamily: FONTS.system,
    fontWeight: '600',
    color: COLORS.textSecondary,
    width: 70,
  },
  trendBarContainer: {
    flex: 1,
    height: 24,
    backgroundColor: COLORS.cardBackground,
    borderRadius: 12,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  trendBar: {
    height: '100%',
    backgroundColor: COLORS.primary,
    borderRadius: 12,
    minWidth: 2,
  },
  trendValue: {
    fontSize: 13,
    fontFamily: FONTS.system,
    fontWeight: 'bold',
    color: COLORS.text,
    width: 70,
    textAlign: 'right',
  },
});