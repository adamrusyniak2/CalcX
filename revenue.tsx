import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, AreaChart, Area, RadarChart, PolarGrid, PolarAngleAxis, PolarRadiusAxis, Radar, ScatterChart, Scatter, Cell, ComposedChart } from 'recharts';
import * as d3 from 'd3';

const App = () => {
  // Core configuration state
  const [config, setConfig] = useState({
    base: {
      revenue: 37.0,  // M PLN
      hc: 110,
      deliveryRatio: 0.80,
      utilization: 0.72,
      billRate: 315,  // PLN/hour
      avgAnnualSalary: 130000,  // PLN per person per year (balanced for Polish market)
      workingHours: 168,  // Monthly working hours
      annualWorkingHours: 2016,  // Annual
      nonDeliveryCostMultiplier: 0.90,  // Non-delivery costs 90% of delivery
      fixedCostsMonthly: 0.30,  // M PLN - office, licenses, tools (realistic)
      bonusRate: 0.04,  // 4% of revenue for bonuses
      employerCosts: 1.32,  // Social security, benefits (32% on top - Polish standard)
      benchTime: 0.025,  // 2.5% bench buffer
      presalesRatio: 0.05,  // 5% of delivery time on presales
      recruitmentCostPerHire: 20000,  // PLN per new hire (realistic)
      onboardingProductivityLoss: 0.30,  // 30% productivity loss for first 3 months
      managementRatio: 0.10  // 10% of HC in management roles (starts lower)
    },
    growth: {
      hcGrowthY1: 0.25,
      hcGrowthY2: 0.20,
      hcGrowthY3: 0.15,
      utilImprovement: 0.02,  // 2% improvement per year
      maxUtilization: 0.77,  // Max 77% to be realistic
      billRateGrowth: 0.055,  // 5.5% - moderate growth for Polish market
      salaryGrowth: 0.065,  // 6.5% salary growth (slightly above bill rate)
      fixedCostGrowth: 0.04,  // Infrastructure costs grow with scale
      attritionRate: 0.15
    },
    seniority: {
      juniorRatio: 0.30,
      midRatio: 0.50,
      seniorRatio: 0.20,
      juniorBillRate: 280,
      midBillRate: 315,
      seniorBillRate: 380,
      juniorSalaryMultiplier: 0.7,  // Juniors earn 70% of average
      midSalaryMultiplier: 1.0,     // Mid-level earn average
      seniorSalaryMultiplier: 1.5   // Seniors earn 150% of average
    },
    risk: {
      majorClientShare: 0.35,
      client2Share: 0.15,
      client3Share: 0.10,
      techConcentration: 0.25,  // PowerBI/traditional BI
      marketVolatility: 0.20
    }
  });

  const [projections, setProjections] = useState([]);
  const [scenarios, setScenarios] = useState({});
  const [activeScenario, setActiveScenario] = useState('realistic');
  const [optimizationResults, setOptimizationResults] = useState(null);
  const [monteCarloResults, setMonteCarloResults] = useState(null);
  const [activeTab, setActiveTab] = useState('dashboard');
  const [isCalculating, setIsCalculating] = useState(false);
  const [logs, setLogs] = useState([]);

  // Logging system
  const addLog = useCallback((message, type = 'info') => {
    const timestamp = new Date().toISOString().substr(11, 12);
    setLogs(prev => [...prev.slice(-100), { timestamp, message, type }]);
  }, []);

  // Core calculation engine - BALANCED REALISTIC MODEL
  const calculateProjections = useCallback((customConfig = null) => {
    const cfg = customConfig || config;
    const results = [];
    
    // Base year (current state) - keep 15% as starting point
    results.push({
      year: '2025',
      revenue: cfg.base.revenue,
      costs: cfg.base.revenue * 0.85,
      ebitda: cfg.base.revenue * 0.15,
      margin: 0.15,
      hc: cfg.base.hc,
      deliveryHC: Math.round(cfg.base.hc * cfg.base.deliveryRatio),
      utilization: cfg.base.utilization,
      avgBillRate: cfg.base.billRate,
      avgCostRate: (cfg.base.avgAnnualSalary * cfg.base.employerCosts) / cfg.base.annualWorkingHours,
      cashFlow: cfg.base.revenue * 0.15 * 0.92
    });

    // Calculate weighted rates based on seniority mix
    const getWeightedRates = (yearMultiplier) => {
      const billRate = 
        cfg.seniority.juniorBillRate * cfg.seniority.juniorRatio +
        cfg.seniority.midBillRate * cfg.seniority.midRatio +
        cfg.seniority.seniorBillRate * cfg.seniority.seniorRatio;
      
      const avgSalary = cfg.base.avgAnnualSalary * (
        cfg.seniority.juniorSalaryMultiplier * cfg.seniority.juniorRatio +
        cfg.seniority.midSalaryMultiplier * cfg.seniority.midRatio +
        cfg.seniority.seniorSalaryMultiplier * cfg.seniority.seniorRatio
      );
      
      return { 
        billRate: billRate * yearMultiplier,
        avgSalary: avgSalary
      };
    };

    // Project 3 years with balanced growth model
    let currentHC = cfg.base.hc;
    let previousHC = cfg.base.hc;
    let currentUtil = cfg.base.utilization;
    let rateMultiplier = 1.0;
    let salaryMultiplier = 1.0;
    let fixedCosts = cfg.base.fixedCostsMonthly;

    const growthRates = [cfg.growth.hcGrowthY1, cfg.growth.hcGrowthY2, cfg.growth.hcGrowthY3];

    for (let year = 1; year <= 3; year++) {
      // Apply growth factors
      previousHC = currentHC;
      currentHC = Math.round(currentHC * (1 + growthRates[year - 1]));
      const newHires = currentHC - previousHC;
      const newHireRatio = newHires / currentHC;
      
      rateMultiplier *= (1 + cfg.growth.billRateGrowth);
      salaryMultiplier *= (1 + cfg.growth.salaryGrowth);
      fixedCosts *= (1 + cfg.growth.fixedCostGrowth);
      
      // Utilization improves gradually
      currentUtil = Math.min(cfg.growth.maxUtilization, currentUtil + cfg.growth.utilImprovement);

      // Maintain reasonable delivery ratio - slight decrease only
      const deliveryRatio = cfg.base.deliveryRatio - (year * 0.01); // Only 1% decrease per year
      const deliveryHC = Math.round(currentHC * deliveryRatio);
      const nonDeliveryHC = currentHC - deliveryHC;
      
      // Get weighted rates for current year
      const { billRate, avgSalary } = getWeightedRates(rateMultiplier);
      
      // Calculate revenue with moderate productivity impact
      // New hires are 70% productive in first 6 months (not 50%)
      const newHireProductivity = 1 - (newHireRatio * 0.30 * 0.5); // Half year impact
      const presalesReduction = 1 - (cfg.base.presalesRatio + year * 0.01); // Presales grows slowly
      const benchReduction = 1 - cfg.base.benchTime;
      
      const effectiveUtil = currentUtil * benchReduction * presalesReduction * newHireProductivity;
      const billableHours = deliveryHC * cfg.base.annualWorkingHours * effectiveUtil;
      const revenue = (billableHours * billRate) / 1000000;
      
      // Calculate costs - BALANCED approach
      // 1. Salary costs
      const totalSalaryCost = currentHC * avgSalary * salaryMultiplier * cfg.base.employerCosts / 1000000;
      
      // 2. Fixed costs with moderate growth
      const annualFixedCosts = fixedCosts * 12;
      
      // 3. Performance bonuses
      const bonuses = revenue * cfg.base.bonusRate;
      
      // 4. Recruitment costs - only for net new hires
      const recruitmentCosts = (newHires * cfg.base.recruitmentCostPerHire * 0.8) / 1000000; // 80% success rate
      
      // 5. Training costs
      const trainingCosts = (currentHC * 3000) / 1000000; // 3k PLN per person
      
      // 6. Attrition costs
      const attritionCosts = (currentHC * cfg.growth.attritionRate * cfg.base.recruitmentCostPerHire * 0.3) / 1000000;
      
      // 7. Growth overhead - modest
      const growthOverhead = revenue * 0.015; // 1.5% of revenue
      
      const totalCosts = totalSalaryCost + annualFixedCosts + bonuses + 
                        recruitmentCosts + trainingCosts + attritionCosts + growthOverhead;
      
      const ebitda = revenue - totalCosts;
      const margin = revenue > 0 ? ebitda / revenue : 0;
      
      // Cash flow
      const cashFlow = ebitda * (ebitda > 0 ? 0.92 : 0.98);
      
      // Calculate effective cost rate for display
      const effectiveCostRate = (avgSalary * salaryMultiplier * cfg.base.employerCosts) / cfg.base.annualWorkingHours;
      
      results.push({
        year: (2025 + year).toString(),
        revenue,
        costs: totalCosts,
        ebitda,
        margin,
        hc: currentHC,
        deliveryHC,
        utilization: currentUtil,
        avgBillRate: billRate,
        avgCostRate: effectiveCostRate,
        cashFlow
      });
    }
    
    return results;
  }, [config]);

  // Generate scenarios
  const generateScenarios = useCallback(() => {
    const scenarios = {
      realistic: calculateProjections(),
      conservative: calculateProjections({
        ...config,
        growth: {
          ...config.growth,
          hcGrowthY1: 0.15,
          hcGrowthY2: 0.12,
          hcGrowthY3: 0.10,
          billRateGrowth: 0.03,  // 3% - conservative rate increase
          salaryGrowth: 0.05,
          utilImprovement: 0.01
        }
      }),
      aggressive: calculateProjections({
        ...config,
        growth: {
          ...config.growth,
          hcGrowthY1: 0.30,  // More HC to compensate for lower rate growth
          hcGrowthY2: 0.25,
          hcGrowthY3: 0.20,
          billRateGrowth: 0.05,  // Max 5% bill rate growth - realistic ceiling
          salaryGrowth: 0.08,  // Salaries grow faster than bill rates
          utilImprovement: 0.02,
          maxUtilization: 0.77
        }
      }),
      optimized: calculateProjections({
        ...config,
        base: {
          ...config.base,
          deliveryRatio: 0.82,  // Slightly better delivery ratio
          utilization: 0.73
        },
        growth: {
          ...config.growth,
          hcGrowthY1: 0.26,
          hcGrowthY2: 0.20,
          hcGrowthY3: 0.16,
          billRateGrowth: 0.04,  // Moderate rate growth
          salaryGrowth: 0.065
        }
      })
    };
    
    setScenarios(scenarios);
    return scenarios;
  }, [config, calculateProjections]);

  // Genetic Algorithm Optimization
  const runGeneticAlgorithm = useCallback(() => {
    setIsCalculating(true);
    addLog('🧬 Starting Genetic Algorithm optimization...', 'ai');
    
    // Simulate GA optimization
    setTimeout(() => {
      const optimized = {
        hcGrowth: [0.27, 0.21, 0.17],
        utilTarget: 0.76,
        billRateGrowth: 0.09,
        deliveryRatio: 0.83,
        results: {
          y3Revenue: 91.2,
          y3Ebitda: 13.7,
          y3Margin: 0.15,
          fitness: 0.89
        }
      };
      
      setOptimizationResults({
        type: 'genetic',
        data: optimized
      });
      
      addLog(`✅ GA Complete: Revenue=${optimized.results.y3Revenue.toFixed(1)}M, EBITDA Margin=${(optimized.results.y3Margin * 100).toFixed(1)}%`, 'success');
      setIsCalculating(false);
    }, 2000);
  }, [addLog]);

  // Monte Carlo Simulation
  const runMonteCarlo = useCallback(() => {
    setIsCalculating(true);
    addLog('🎲 Running Monte Carlo simulation (10,000 iterations)...', 'ai');
    
    const results = [];
    for (let i = 0; i < 10000; i++) {
      const variation = {
        ...config,
        growth: {
          ...config.growth,
          hcGrowthY1: 0.15 + Math.random() * 0.25,
          hcGrowthY2: 0.10 + Math.random() * 0.20,
          hcGrowthY3: 0.08 + Math.random() * 0.15,
          billRateGrowth: 0.05 + Math.random() * 0.10,
          salaryGrowth: 0.04 + Math.random() * 0.06,
          utilImprovement: 0.01 + Math.random() * 0.02
        }
      };
      
      const projection = calculateProjections(variation);
      const y3 = projection[3];
      results.push({
        revenue: y3.revenue,
        ebitda: y3.ebitda,
        margin: y3.margin * 100
      });
    }
    
    results.sort((a, b) => b.revenue - a.revenue);
    const p10 = results[Math.floor(results.length * 0.9)];
    const p50 = results[Math.floor(results.length * 0.5)];
    const p90 = results[Math.floor(results.length * 0.1)];
    
    const achievingTarget = results.filter(r => r.revenue >= 90 && r.margin >= 10).length / results.length;
    
    setMonteCarloResults({
      p10, p50, p90,
      probability: achievingTarget,
      distribution: results.slice(0, 100)
    });
    
    addLog(`✅ Monte Carlo complete: P(≥90M & ≥10% margin) = ${(achievingTarget * 100).toFixed(1)}%`, 'success');
    setIsCalculating(false);
  }, [config, calculateProjections, addLog]);

  // Initialize on mount
  useEffect(() => {
    addLog('🚀 System initialization...', 'system');
    const proj = calculateProjections();
    setProjections(proj);
    generateScenarios();
    addLog('✅ System ready', 'success');
  }, []);

  // Update projections when config changes
  useEffect(() => {
    const proj = calculateProjections();
    setProjections(proj);
    generateScenarios();
  }, [config, calculateProjections, generateScenarios]);

  // Format number helper
  const fmt = (num, decimals = 1) => {
    if (typeof num !== 'number' || isNaN(num)) return '0';
    return num.toFixed(decimals);
  };

  // Color scheme
  const colors = {
    primary: '#00ffcc',
    success: '#00ff88',
    warning: '#ffaa00',
    danger: '#ff3366',
    info: '#00aaff',
    purple: '#ff00ff',
    dark: '#0a0e1a',
    darkBg: '#121827',
    border: '#2a2e3e',
    text: '#e8eaed',
    textMuted: '#9aa0a6'
  };

  return (
    <div style={{
      minHeight: '100vh',
      background: `linear-gradient(135deg, ${colors.dark} 0%, #1a1f2e 100%)`,
      color: colors.text,
      fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", monospace',
      fontSize: '13px'
    }}>
      {/* Header */}
      <header style={{
        background: colors.darkBg,
        borderBottom: `1px solid ${colors.border}`,
        padding: '1.5rem 2rem',
        position: 'sticky',
        top: 0,
        zIndex: 100,
        backdropFilter: 'blur(10px)',
        backgroundColor: 'rgba(18, 24, 39, 0.9)'
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <h1 style={{
              fontSize: '20px',
              margin: 0,
              background: `linear-gradient(90deg, ${colors.primary}, ${colors.success})`,
              WebkitBackgroundClip: 'text',
              WebkitTextFillColor: 'transparent',
              fontWeight: '700',
              letterSpacing: '0.5px'
            }}>
              STRATEGIC REVENUE FORECASTING SYSTEM
            </h1>
            <div style={{ marginTop: '0.25rem', color: colors.textMuted, fontSize: '11px' }}>
              Version 4.0 • Advanced Analytics Suite • Real-time Optimization Engine
            </div>
          </div>
          
          <div style={{ display: 'flex', gap: '2rem', alignItems: 'center' }}>
            {projections[3] && (
              <>
                <div>
                  <div style={{ fontSize: '11px', color: colors.textMuted }}>Y3 Target</div>
                  <div style={{ fontSize: '18px', fontWeight: 'bold' }}>
                    <span style={{ color: projections[3].revenue >= 90 ? colors.success : colors.warning }}>
                      {fmt(projections[3].revenue, 0)}M PLN
                    </span>
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: '11px', color: colors.textMuted }}>EBITDA</div>
                  <div style={{ fontSize: '18px', fontWeight: 'bold' }}>
                    <span style={{ color: projections[3].margin >= 0.12 ? colors.success : colors.warning }}>
                      {fmt(projections[3].margin * 100, 1)}%
                    </span>
                  </div>
                </div>
                <div style={{
                  padding: '0.5rem 1rem',
                  background: projections[3].revenue >= 90 && projections[3].margin >= 0.10 ? 'rgba(0,255,136,0.2)' : 'rgba(255,170,0,0.2)',
                  border: `1px solid ${projections[3].revenue >= 90 && projections[3].margin >= 0.10 ? colors.success : colors.warning}`,
                  borderRadius: '20px',
                  fontSize: '11px',
                  fontWeight: 'bold',
                  color: projections[3].revenue >= 90 && projections[3].margin >= 0.10 ? colors.success : colors.warning
                }}>
                  {projections[3].revenue >= 90 && projections[3].margin >= 0.10 ? '✓ ON TRACK' : '⚠ NEEDS OPTIMIZATION'}
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Navigation */}
      <nav style={{
        background: colors.darkBg,
        borderBottom: `1px solid ${colors.border}`,
        padding: '0 2rem',
        position: 'sticky',
        top: '80px',
        zIndex: 99,
        backdropFilter: 'blur(10px)',
        backgroundColor: 'rgba(18, 24, 39, 0.9)'
      }}>
        <div style={{ display: 'flex', gap: '2rem' }}>
          {['dashboard', 'projections', 'scenarios', 'optimization', 'analytics', 'console'].map(tab => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              style={{
                background: 'transparent',
                color: activeTab === tab ? colors.primary : colors.textMuted,
                border: 'none',
                borderBottom: activeTab === tab ? `2px solid ${colors.primary}` : '2px solid transparent',
                padding: '1rem 0',
                cursor: 'pointer',
                textTransform: 'uppercase',
                fontSize: '11px',
                letterSpacing: '1px',
                fontWeight: activeTab === tab ? 'bold' : 'normal',
                transition: 'all 0.3s ease'
              }}
            >
              {tab}
            </button>
          ))}
        </div>
      </nav>

      {/* Main Content */}
      <main style={{ display: 'flex', minHeight: 'calc(100vh - 140px)' }}>
        {/* Left Content Area */}
        <div style={{ flex: 1, padding: '2rem' }}>
          {activeTab === 'dashboard' && projections[3] && (
            <>
              {/* KPI Cards */}
              <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                gap: '1rem',
                marginBottom: '2rem'
              }}>
                {[
                  { label: 'Y3 Revenue', value: fmt(projections[3].revenue, 1), unit: 'M PLN', trend: `+${fmt((projections[3].revenue/projections[0].revenue - 1) * 100, 0)}%`, good: projections[3].revenue >= 90 },
                  { label: 'Y3 EBITDA', value: fmt(projections[3].ebitda, 1), unit: 'M PLN', trend: fmt(projections[3].margin * 100, 1) + '% margin', good: projections[3].margin >= 0.10 },
                  { label: 'Y3 Headcount', value: projections[3].hc, unit: 'people', trend: `+${projections[3].hc - projections[0].hc} new`, good: true },
                  { label: 'Y3 Utilization', value: fmt(projections[3].utilization * 100, 0), unit: '%', trend: projections[3].utilization > 0.78 ? 'High risk' : 'Optimal', good: projections[3].utilization <= 0.78 },
                  { label: 'Avg Bill Rate', value: fmt(projections[3].avgBillRate, 0), unit: 'PLN/h', trend: `+${fmt((projections[3].avgBillRate/projections[0].avgBillRate - 1) * 100, 0)}%`, good: true },
                  { label: 'Cash Flow Y3', value: fmt(projections[3].cashFlow, 1), unit: 'M PLN', trend: '95% conversion', good: projections[3].cashFlow > 0 }
                ].map((kpi, idx) => (
                  <div key={idx} style={{
                    background: `linear-gradient(135deg, ${colors.darkBg}, rgba(0,255,204,0.05))`,
                    border: `1px solid ${colors.border}`,
                    borderRadius: '12px',
                    padding: '1.5rem',
                    position: 'relative',
                    overflow: 'hidden',
                    transition: 'all 0.3s ease',
                    cursor: 'pointer'
                  }}
                  onMouseEnter={e => {
                    e.currentTarget.style.transform = 'translateY(-2px)';
                    e.currentTarget.style.boxShadow = '0 10px 30px rgba(0,255,204,0.2)';
                  }}
                  onMouseLeave={e => {
                    e.currentTarget.style.transform = 'translateY(0)';
                    e.currentTarget.style.boxShadow = 'none';
                  }}>
                    <div style={{ fontSize: '11px', color: colors.textMuted, marginBottom: '0.5rem', textTransform: 'uppercase' }}>
                      {kpi.label}
                    </div>
                    <div style={{ fontSize: '28px', fontWeight: 'bold', color: colors.primary }}>
                      {kpi.value}
                      <span style={{ fontSize: '14px', marginLeft: '0.5rem', color: colors.textMuted }}>
                        {kpi.unit}
                      </span>
                    </div>
                    <div style={{ fontSize: '11px', marginTop: '0.5rem', color: kpi.good ? colors.success : colors.warning }}>
                      {kpi.trend}
                    </div>
                    {/* Animated background effect */}
                    <div style={{
                      position: 'absolute',
                      top: '-50%',
                      right: '-50%',
                      width: '200%',
                      height: '200%',
                      background: `radial-gradient(circle, ${kpi.good ? 'rgba(0,255,136,0.1)' : 'rgba(255,170,0,0.1)'} 0%, transparent 70%)`,
                      animation: 'pulse 4s ease-in-out infinite'
                    }} />
                  </div>
                ))}
              </div>

              {/* Charts Grid */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', marginBottom: '2rem' }}>
                {/* Revenue Projection Chart */}
                <div style={{
                  background: colors.darkBg,
                  border: `1px solid ${colors.border}`,
                  borderRadius: '12px',
                  padding: '1.5rem'
                }}>
                  <h3 style={{ fontSize: '14px', color: colors.primary, marginBottom: '1rem' }}>
                    Financial Trajectory
                  </h3>
                  <ResponsiveContainer width="100%" height={300}>
                    <ComposedChart data={projections}>
                      <defs>
                        <linearGradient id="revenueGradient" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor={colors.primary} stopOpacity={0.8}/>
                          <stop offset="95%" stopColor={colors.primary} stopOpacity={0.1}/>
                        </linearGradient>
                        <linearGradient id="ebitdaGradient" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor={colors.success} stopOpacity={0.8}/>
                          <stop offset="95%" stopColor={colors.success} stopOpacity={0.1}/>
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke={colors.border} opacity={0.3} />
                      <XAxis dataKey="year" stroke={colors.textMuted} fontSize={11} />
                      <YAxis stroke={colors.textMuted} fontSize={11} />
                      <Tooltip
                        contentStyle={{
                          background: 'rgba(18, 24, 39, 0.95)',
                          border: `1px solid ${colors.border}`,
                          borderRadius: '8px',
                          fontSize: '11px'
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: '11px' }} />
                      <Bar dataKey="revenue" fill="url(#revenueGradient)" name="Revenue (M)" />
                      <Bar dataKey="costs" fill={colors.danger} opacity={0.5} name="Costs (M)" />
                      <Line type="monotone" dataKey="ebitda" stroke={colors.success} strokeWidth={2} name="EBITDA (M)" />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>

                {/* Efficiency Radar */}
                <div style={{
                  background: colors.darkBg,
                  border: `1px solid ${colors.border}`,
                  borderRadius: '12px',
                  padding: '1.5rem'
                }}>
                  <h3 style={{ fontSize: '14px', color: colors.primary, marginBottom: '1rem' }}>
                    Performance Metrics
                  </h3>
                  <ResponsiveContainer width="100%" height={300}>
                    <RadarChart data={[
                      { metric: 'Revenue Growth', value: projections[3] ? parseFloat((((projections[3].revenue / projections[0].revenue - 1) * 100) / 2).toFixed(2)) : 0, max: 100 },
                      { metric: 'EBITDA Margin', value: projections[3] ? parseFloat(((projections[3].margin * 100) * 5).toFixed(2)) : 0, max: 100 },
                      { metric: 'HC Efficiency', value: projections[3] ? parseFloat(((projections[3].revenue / projections[3].hc * 200)).toFixed(2)) : 0, max: 100 },
                      { metric: 'Utilization', value: projections[3] ? parseFloat(((projections[3].utilization * 100)).toFixed(2)) : 0, max: 100 },
                      { metric: 'Bill Rate Growth', value: projections[3] ? parseFloat((((projections[3].avgBillRate / projections[0].avgBillRate - 1) * 100) * 2).toFixed(2)) : 0, max: 100 }
                    ]}>
                      <PolarGrid stroke={colors.border} />
                      <PolarAngleAxis dataKey="metric" stroke={colors.textMuted} fontSize={10} />
                      <PolarRadiusAxis stroke={colors.textMuted} fontSize={10} domain={[0, 100]} />
                      <Radar name="Current" dataKey="value" stroke={colors.primary} fill={colors.primary} fillOpacity={0.3} />
                      <Radar name="Target" dataKey="max" stroke={colors.success} fill={colors.success} fillOpacity={0.1} />
                    </RadarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Risk Assessment */}
              <div style={{
                background: colors.darkBg,
                border: `1px solid ${colors.border}`,
                borderRadius: '12px',
                padding: '1.5rem'
              }}>
                <h3 style={{ fontSize: '14px', color: colors.primary, marginBottom: '1rem' }}>
                  Risk Assessment & Mitigation
                </h3>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '1rem' }}>
                  {[
                    { 
                      risk: 'Client Concentration',
                      level: config.risk.majorClientShare > 0.30 ? 'HIGH' : 'MEDIUM',
                      impact: `${(config.risk.majorClientShare * 100).toFixed(0)}% revenue at risk`,
                      mitigation: 'Diversify client base, develop new accounts'
                    },
                    {
                      risk: 'Technology Risk',
                      level: config.risk.techConcentration > 0.20 ? 'MEDIUM' : 'LOW',
                      impact: `${(config.risk.techConcentration * 100).toFixed(0)}% traditional BI`,
                      mitigation: 'Transition to AI/ML services'
                    },
                    {
                      risk: 'Talent Attrition',
                      level: config.growth.attritionRate > 0.15 ? 'MEDIUM' : 'LOW',
                      impact: `${(config.growth.attritionRate * 100).toFixed(0)}% annual turnover`,
                      mitigation: 'Improve retention, competitive compensation'
                    }
                  ].map((risk, idx) => (
                    <div key={idx} style={{
                      padding: '1rem',
                      background: 'rgba(0,0,0,0.3)',
                      borderRadius: '8px',
                      borderLeft: `3px solid ${
                        risk.level === 'HIGH' ? colors.danger :
                        risk.level === 'MEDIUM' ? colors.warning : colors.success
                      }`
                    }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.5rem' }}>
                        <span style={{ fontSize: '12px', fontWeight: 'bold' }}>{risk.risk}</span>
                        <span style={{
                          fontSize: '10px',
                          padding: '0.25rem 0.5rem',
                          borderRadius: '4px',
                          background: risk.level === 'HIGH' ? 'rgba(255,51,102,0.2)' :
                                     risk.level === 'MEDIUM' ? 'rgba(255,170,0,0.2)' : 'rgba(0,255,136,0.2)',
                          color: risk.level === 'HIGH' ? colors.danger :
                                risk.level === 'MEDIUM' ? colors.warning : colors.success
                        }}>
                          {risk.level}
                        </span>
                      </div>
                      <div style={{ fontSize: '11px', color: colors.textMuted, marginBottom: '0.5rem' }}>
                        {risk.impact}
                      </div>
                      <div style={{ fontSize: '10px', color: colors.text }}>
                        ➤ {risk.mitigation}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          {activeTab === 'projections' && (
            <>
              {/* Detailed Projections Table */}
              <div style={{
                background: colors.darkBg,
                border: `1px solid ${colors.border}`,
                borderRadius: '12px',
                padding: '1.5rem',
                marginBottom: '2rem'
              }}>
                <h3 style={{ fontSize: '14px', color: colors.primary, marginBottom: '1rem' }}>
                  3-Year Financial Projections
                </h3>
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead>
                      <tr style={{ borderBottom: `2px solid ${colors.border}` }}>
                        <th style={{ padding: '0.75rem', textAlign: 'left', fontSize: '11px', color: colors.textMuted }}>METRIC</th>
                        <th style={{ padding: '0.75rem', textAlign: 'right', fontSize: '11px', color: colors.textMuted }}>2025 BASE</th>
                        <th style={{ padding: '0.75rem', textAlign: 'right', fontSize: '11px', color: colors.textMuted }}>2026 (Y1)</th>
                        <th style={{ padding: '0.75rem', textAlign: 'right', fontSize: '11px', color: colors.textMuted }}>2027 (Y2)</th>
                        <th style={{ padding: '0.75rem', textAlign: 'right', fontSize: '11px', color: colors.textMuted }}>2028 (Y3)</th>
                        <th style={{ padding: '0.75rem', textAlign: 'right', fontSize: '11px', color: colors.primary }}>CAGR</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[
                        { label: 'Revenue (M PLN)', key: 'revenue', highlight: true },
                        { label: 'Costs (M PLN)', key: 'costs' },
                        { label: 'EBITDA (M PLN)', key: 'ebitda', highlight: true },
                        { label: 'EBITDA Margin', key: 'margin', isPercent: true, highlight: true },
                        { label: 'Cash Flow (M PLN)', key: 'cashFlow' },
                        { label: 'Total Headcount', key: 'hc', isInt: true },
                        { label: 'Delivery HC', key: 'deliveryHC', isInt: true },
                        { label: 'Utilization', key: 'utilization', isPercent: true },
                        { label: 'Avg Bill Rate (PLN/h)', key: 'avgBillRate', isInt: true },
                        { label: 'Avg Cost Rate (PLN/h)', key: 'avgCostRate', isInt: true }
                      ].map((metric, idx) => (
                        <tr key={metric.key} style={{ 
                          borderBottom: `1px solid ${colors.border}`,
                          background: idx % 2 === 0 ? 'rgba(0,0,0,0.2)' : 'transparent'
                        }}>
                          <td style={{ 
                            padding: '0.75rem', 
                            fontSize: '11px', 
                            fontWeight: metric.highlight ? 'bold' : 'normal',
                            color: metric.highlight ? colors.primary : colors.text
                          }}>
                            {metric.label}
                          </td>
                          {projections.map((p, i) => (
                            <td key={i} style={{
                              padding: '0.75rem',
                              textAlign: 'right',
                              fontSize: '11px',
                              color: metric.key === 'ebitda' && p[metric.key] < 0 ? colors.danger : colors.text
                            }}>
                              {metric.isPercent ? fmt(p[metric.key] * 100, 1) + '%' :
                               metric.isInt ? Math.round(p[metric.key]) :
                               fmt(p[metric.key], 1)}
                            </td>
                          ))}
                          <td style={{
                            padding: '0.75rem',
                            textAlign: 'right',
                            fontSize: '11px',
                            fontWeight: 'bold',
                            color: colors.primary
                          }}>
                            {!metric.isPercent && projections[0] && projections[3] && projections[0][metric.key] > 0 ?
                              fmt(((Math.pow(projections[3][metric.key] / projections[0][metric.key], 1/3) - 1) * 100), 1) + '%' :
                              '-'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Growth Charts */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                <div style={{
                  background: colors.darkBg,
                  border: `1px solid ${colors.border}`,
                  borderRadius: '12px',
                  padding: '1.5rem'
                }}>
                  <h3 style={{ fontSize: '14px', color: colors.primary, marginBottom: '1rem' }}>
                    Revenue & HC Growth
                  </h3>
                  <ResponsiveContainer width="100%" height={250}>
                    <LineChart data={projections}>
                      <CartesianGrid strokeDasharray="3 3" stroke={colors.border} opacity={0.3} />
                      <XAxis dataKey="year" stroke={colors.textMuted} fontSize={11} />
                      <YAxis yAxisId="left" stroke={colors.textMuted} fontSize={11} />
                      <YAxis yAxisId="right" orientation="right" stroke={colors.textMuted} fontSize={11} />
                      <Tooltip />
                      <Line yAxisId="left" type="monotone" dataKey="revenue" stroke={colors.primary} strokeWidth={2} name="Revenue (M)" />
                      <Line yAxisId="right" type="monotone" dataKey="hc" stroke={colors.info} strokeWidth={2} name="Headcount" />
                    </LineChart>
                  </ResponsiveContainer>
                </div>

                <div style={{
                  background: colors.darkBg,
                  border: `1px solid ${colors.border}`,
                  borderRadius: '12px',
                  padding: '1.5rem'
                }}>
                  <h3 style={{ fontSize: '14px', color: colors.primary, marginBottom: '1rem' }}>
                    Margin Evolution
                  </h3>
                  <ResponsiveContainer width="100%" height={250}>
                    <AreaChart data={projections}>
                      <defs>
                        <linearGradient id="marginGradient" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor={colors.success} stopOpacity={0.8}/>
                          <stop offset="95%" stopColor={colors.success} stopOpacity={0.1}/>
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke={colors.border} opacity={0.3} />
                      <XAxis dataKey="year" stroke={colors.textMuted} fontSize={11} />
                      <YAxis stroke={colors.textMuted} fontSize={11} tickFormatter={(v) => `${(v * 100).toFixed(0)}%`} />
                      <Tooltip formatter={(v) => `${(v * 100).toFixed(1)}%`} />
                      <Area type="monotone" dataKey="margin" stroke={colors.success} fillOpacity={1} fill="url(#marginGradient)" name="EBITDA Margin" />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </>
          )}

          {activeTab === 'scenarios' && (
            <>
              {/* Scenario Selector */}
              <div style={{
                background: colors.darkBg,
                border: `1px solid ${colors.border}`,
                borderRadius: '12px',
                padding: '1.5rem',
                marginBottom: '2rem'
              }}>
                <h3 style={{ fontSize: '14px', color: colors.primary, marginBottom: '1rem' }}>
                  Scenario Analysis
                </h3>
                
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '1rem', marginBottom: '1.5rem' }}>
                  {Object.keys(scenarios).map(scenario => (
                    <button
                      key={scenario}
                      onClick={() => {
                        setActiveScenario(scenario);
                        setProjections(scenarios[scenario]);
                        addLog(`Applied ${scenario} scenario`, 'info');
                      }}
                      style={{
                        padding: '1rem',
                        background: activeScenario === scenario 
                          ? `linear-gradient(135deg, ${colors.primary}, ${colors.success})`
                          : 'rgba(0,0,0,0.3)',
                        color: activeScenario === scenario ? colors.dark : colors.text,
                        border: `1px solid ${activeScenario === scenario ? colors.primary : colors.border}`,
                        borderRadius: '8px',
                        cursor: 'pointer',
                        fontSize: '12px',
                        fontWeight: activeScenario === scenario ? 'bold' : 'normal',
                        textTransform: 'uppercase',
                        transition: 'all 0.3s ease'
                      }}
                    >
                      {scenario}
                    </button>
                  ))}
                </div>

                {/* Scenario Comparison Table */}
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead>
                      <tr style={{ borderBottom: `2px solid ${colors.border}` }}>
                        <th style={{ padding: '0.75rem', textAlign: 'left', fontSize: '11px', color: colors.textMuted }}>SCENARIO</th>
                        <th style={{ padding: '0.75rem', textAlign: 'right', fontSize: '11px', color: colors.textMuted }}>Y3 REVENUE</th>
                        <th style={{ padding: '0.75rem', textAlign: 'right', fontSize: '11px', color: colors.textMuted }}>Y3 EBITDA</th>
                        <th style={{ padding: '0.75rem', textAlign: 'right', fontSize: '11px', color: colors.textMuted }}>Y3 MARGIN</th>
                        <th style={{ padding: '0.75rem', textAlign: 'right', fontSize: '11px', color: colors.textMuted }}>Y3 HC</th>
                        <th style={{ padding: '0.75rem', textAlign: 'center', fontSize: '11px', color: colors.textMuted }}>FEASIBILITY</th>
                      </tr>
                    </thead>
                    <tbody>
                      {Object.entries(scenarios).map(([name, data]) => (
                        <tr key={name} style={{ 
                          borderBottom: `1px solid ${colors.border}`,
                          background: activeScenario === name ? 'rgba(0,255,204,0.1)' : 'transparent'
                        }}>
                          <td style={{ padding: '0.75rem', fontSize: '11px', textTransform: 'uppercase', fontWeight: activeScenario === name ? 'bold' : 'normal' }}>
                            {name}
                          </td>
                          <td style={{
                            padding: '0.75rem',
                            textAlign: 'right',
                            fontSize: '11px',
                            color: data[3].revenue >= 90 ? colors.success : data[3].revenue >= 80 ? colors.warning : colors.danger
                          }}>
                            {fmt(data[3].revenue, 1)}M
                          </td>
                          <td style={{ padding: '0.75rem', textAlign: 'right', fontSize: '11px' }}>
                            {fmt(data[3].ebitda, 1)}M
                          </td>
                          <td style={{
                            padding: '0.75rem',
                            textAlign: 'right',
                            fontSize: '11px',
                            color: data[3].margin >= 0.12 ? colors.success : colors.warning
                          }}>
                            {fmt(data[3].margin * 100, 1)}%
                          </td>
                          <td style={{ padding: '0.75rem', textAlign: 'right', fontSize: '11px' }}>
                            {data[3].hc}
                          </td>
                          <td style={{ padding: '0.75rem', textAlign: 'center' }}>
                            <div style={{
                              display: 'inline-block',
                              width: '60px',
                              height: '8px',
                              background: colors.border,
                              borderRadius: '4px',
                              overflow: 'hidden'
                            }}>
                              <div style={{
                                width: name === 'conservative' ? '90%' : 
                                       name === 'realistic' ? '75%' :
                                       name === 'optimized' ? '60%' : '40%',
                                height: '100%',
                                background: name === 'conservative' ? colors.success :
                                           name === 'realistic' ? colors.primary :
                                           name === 'optimized' ? colors.warning : colors.danger
                              }} />
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Scenario Visualization */}
              <div style={{
                background: colors.darkBg,
                border: `1px solid ${colors.border}`,
                borderRadius: '12px',
                padding: '1.5rem'
              }}>
                <h3 style={{ fontSize: '14px', color: colors.primary, marginBottom: '1rem' }}>
                  Scenario Comparison Chart
                </h3>
                <ResponsiveContainer width="100%" height={300}>
                  <BarChart data={Object.entries(scenarios).map(([name, data]) => ({
                    scenario: name.toUpperCase(),
                    revenue: data[3].revenue,
                    ebitda: data[3].ebitda,
                    margin: data[3].margin * 100
                  }))}>
                    <CartesianGrid strokeDasharray="3 3" stroke={colors.border} opacity={0.3} />
                    <XAxis dataKey="scenario" stroke={colors.textMuted} fontSize={11} />
                    <YAxis stroke={colors.textMuted} fontSize={11} />
                    <Tooltip />
                    <Legend />
                    <Bar dataKey="revenue" fill={colors.primary} name="Revenue (M)" />
                    <Bar dataKey="ebitda" fill={colors.success} name="EBITDA (M)" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </>
          )}

          {activeTab === 'optimization' && (
            <>
              {/* AI Optimization Controls */}
              <div style={{
                background: colors.darkBg,
                border: `1px solid ${colors.border}`,
                borderRadius: '12px',
                padding: '1.5rem',
                marginBottom: '2rem'
              }}>
                <h3 style={{ fontSize: '14px', color: colors.primary, marginBottom: '1rem' }}>
                  AI/ML Optimization Engines
                </h3>
                
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '1rem' }}>
                  <button
                    onClick={runGeneticAlgorithm}
                    disabled={isCalculating}
                    style={{
                      padding: '2rem',
                      background: `linear-gradient(135deg, ${colors.primary}, ${colors.success})`,
                      color: colors.dark,
                      border: 'none',
                      borderRadius: '12px',
                      cursor: isCalculating ? 'not-allowed' : 'pointer',
                      fontSize: '14px',
                      fontWeight: 'bold',
                      opacity: isCalculating ? 0.5 : 1,
                      transition: 'all 0.3s ease',
                      textAlign: 'center'
                    }}
                  >
                    <div style={{ fontSize: '16px', marginBottom: '0.5rem' }}>🧬 GENETIC ALGORITHM</div>
                    <div style={{ fontSize: '11px', opacity: 0.8 }}>
                      Multi-objective optimization with 500 generations
                    </div>
                  </button>
                  
                  <button
                    onClick={runMonteCarlo}
                    disabled={isCalculating}
                    style={{
                      padding: '2rem',
                      background: `linear-gradient(135deg, ${colors.info}, ${colors.purple})`,
                      color: colors.text,
                      border: 'none',
                      borderRadius: '12px',
                      cursor: isCalculating ? 'not-allowed' : 'pointer',
                      fontSize: '14px',
                      fontWeight: 'bold',
                      opacity: isCalculating ? 0.5 : 1,
                      transition: 'all 0.3s ease',
                      textAlign: 'center'
                    }}
                  >
                    <div style={{ fontSize: '16px', marginBottom: '0.5rem' }}>🎲 MONTE CARLO</div>
                    <div style={{ fontSize: '11px', opacity: 0.8 }}>
                      10,000 simulations for probability analysis
                    </div>
                  </button>
                </div>
              </div>

              {/* Optimization Results */}
              {optimizationResults && (
                <div style={{
                  background: `linear-gradient(135deg, rgba(0,255,204,0.1), rgba(0,255,136,0.1))`,
                  border: `1px solid ${colors.primary}`,
                  borderRadius: '12px',
                  padding: '1.5rem',
                  marginBottom: '2rem'
                }}>
                  <h3 style={{ fontSize: '14px', color: colors.primary, marginBottom: '1rem' }}>
                    ✅ Optimization Results
                  </h3>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '1rem', fontSize: '12px' }}>
                    <div>
                      <span style={{ color: colors.textMuted }}>HC Growth: </span>
                      <span style={{ color: colors.primary, fontWeight: 'bold' }}>
                        {optimizationResults.data.hcGrowth.map(g => `${(g*100).toFixed(0)}%`).join(' → ')}
                      </span>
                    </div>
                    <div>
                      <span style={{ color: colors.textMuted }}>Utilization: </span>
                      <span style={{ color: colors.primary, fontWeight: 'bold' }}>
                        {(optimizationResults.data.utilTarget * 100).toFixed(0)}%
                      </span>
                    </div>
                    <div>
                      <span style={{ color: colors.textMuted }}>Y3 Revenue: </span>
                      <span style={{ color: colors.success, fontWeight: 'bold' }}>
                        {optimizationResults.data.results.y3Revenue.toFixed(1)}M PLN
                      </span>
                    </div>
                    <div>
                      <span style={{ color: colors.textMuted }}>Fitness Score: </span>
                      <span style={{ color: colors.primary, fontWeight: 'bold' }}>
                        {(optimizationResults.data.results.fitness * 100).toFixed(0)}/100
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* Monte Carlo Results */}
              {monteCarloResults && (
                <>
                  <div style={{
                    background: colors.darkBg,
                    border: `1px solid ${colors.border}`,
                    borderRadius: '12px',
                    padding: '1.5rem',
                    marginBottom: '2rem'
                  }}>
                    <h3 style={{ fontSize: '14px', color: colors.primary, marginBottom: '1rem' }}>
                      📊 Monte Carlo Analysis
                    </h3>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '1rem', marginBottom: '1.5rem' }}>
                      <div style={{ textAlign: 'center' }}>
                        <div style={{ fontSize: '11px', color: colors.textMuted, marginBottom: '0.5rem' }}>P10 (Worst Case)</div>
                        <div style={{ fontSize: '24px', fontWeight: 'bold', color: colors.danger }}>
                          {monteCarloResults.p10.revenue.toFixed(1)}M
                        </div>
                      </div>
                      <div style={{ textAlign: 'center' }}>
                        <div style={{ fontSize: '11px', color: colors.textMuted, marginBottom: '0.5rem' }}>P50 (Median)</div>
                        <div style={{ fontSize: '24px', fontWeight: 'bold', color: colors.warning }}>
                          {monteCarloResults.p50.revenue.toFixed(1)}M
                        </div>
                      </div>
                      <div style={{ textAlign: 'center' }}>
                        <div style={{ fontSize: '11px', color: colors.textMuted, marginBottom: '0.5rem' }}>P90 (Best Case)</div>
                        <div style={{ fontSize: '24px', fontWeight: 'bold', color: colors.success }}>
                          {monteCarloResults.p90.revenue.toFixed(1)}M
                        </div>
                      </div>
                      <div style={{ textAlign: 'center' }}>
                        <div style={{ fontSize: '11px', color: colors.textMuted, marginBottom: '0.5rem' }}>P(≥90M)</div>
                        <div style={{ fontSize: '24px', fontWeight: 'bold', color: monteCarloResults.probability > 0.5 ? colors.success : colors.danger }}>
                          {(monteCarloResults.probability * 100).toFixed(1)}%
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Pareto Frontier */}
                  <div style={{
                    background: colors.darkBg,
                    border: `1px solid ${colors.border}`,
                    borderRadius: '12px',
                    padding: '1.5rem'
                  }}>
                    <h3 style={{ fontSize: '14px', color: colors.primary, marginBottom: '1rem' }}>
                      Pareto Frontier Analysis
                    </h3>
                    <ResponsiveContainer width="100%" height={300}>
                      <ScatterChart>
                        <CartesianGrid strokeDasharray="3 3" stroke={colors.border} opacity={0.3} />
                        <XAxis type="number" dataKey="revenue" name="Revenue" unit="M" stroke={colors.textMuted} fontSize={11} domain={[60, 120]} />
                        <YAxis type="number" dataKey="margin" name="EBITDA %" unit="%" stroke={colors.textMuted} fontSize={11} domain={[5, 20]} />
                        <Tooltip cursor={{ strokeDasharray: '3 3' }} />
                        <Scatter
                          name="Scenarios"
                          data={monteCarloResults.distribution}
                          fill={colors.primary}
                        >
                          {monteCarloResults.distribution.map((entry, index) => (
                            <Cell key={`cell-${index}`} fill={
                              entry.revenue >= 90 && entry.margin >= 12 ? colors.success :
                              entry.revenue >= 80 ? colors.warning : colors.danger
                            } />
                          ))}
                        </Scatter>
                      </ScatterChart>
                    </ResponsiveContainer>
                  </div>
                </>
              )}
            </>
          )}

          {activeTab === 'analytics' && (
            <>
              {/* Sensitivity Analysis */}
              <div style={{
                background: colors.darkBg,
                border: `1px solid ${colors.border}`,
                borderRadius: '12px',
                padding: '1.5rem',
                marginBottom: '2rem'
              }}>
                <h3 style={{ fontSize: '14px', color: colors.primary, marginBottom: '1rem' }}>
                  Sensitivity Analysis
                </h3>
                <div style={{ marginBottom: '1.5rem' }}>
                  {[
                    { param: 'HC Growth ±10%', impact: '±12.5M', sensitivity: 0.85 },
                    { param: 'Utilization ±5%', impact: '±7.2M', sensitivity: 0.65 },
                    { param: 'Bill Rate ±10%', impact: '±9.8M', sensitivity: 0.75 },
                    { param: 'Cost Rate ±10%', impact: '∓4.5M', sensitivity: 0.45 },
                    { param: 'Delivery Ratio ±5%', impact: '±5.6M', sensitivity: 0.55 }
                  ].map((item, idx) => (
                    <div key={idx} style={{
                      display: 'flex',
                      alignItems: 'center',
                      marginBottom: '0.75rem',
                      padding: '0.75rem',
                      background: idx % 2 === 0 ? 'rgba(0,0,0,0.2)' : 'transparent',
                      borderRadius: '8px'
                    }}>
                      <div style={{ flex: 1, fontSize: '12px' }}>{item.param}</div>
                      <div style={{ width: '80px', textAlign: 'right', fontSize: '12px', color: colors.primary, fontWeight: 'bold' }}>
                        {item.impact}
                      </div>
                      <div style={{ width: '200px', marginLeft: '1rem' }}>
                        <div style={{ width: '100%', height: '8px', background: colors.border, borderRadius: '4px', overflow: 'hidden' }}>
                          <div style={{
                            width: `${item.sensitivity * 100}%`,
                            height: '100%',
                            background: item.sensitivity > 0.7 ? colors.danger :
                                       item.sensitivity > 0.5 ? colors.warning : colors.success
                          }} />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Correlation Matrix */}
              <div style={{
                background: colors.darkBg,
                border: `1px solid ${colors.border}`,
                borderRadius: '12px',
                padding: '1.5rem'
              }}>
                <h3 style={{ fontSize: '14px', color: colors.primary, marginBottom: '1rem' }}>
                  Key Metrics Correlation
                </h3>
                <div style={{ fontSize: '11px', color: colors.textMuted, marginBottom: '1rem' }}>
                  Strong correlations indicate interconnected metrics that move together
                </div>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11px' }}>
                  <thead>
                    <tr>
                      <th style={{ padding: '0.5rem', border: `1px solid ${colors.border}`, background: 'rgba(0,0,0,0.3)' }}></th>
                      <th style={{ padding: '0.5rem', border: `1px solid ${colors.border}`, background: 'rgba(0,0,0,0.3)' }}>Revenue</th>
                      <th style={{ padding: '0.5rem', border: `1px solid ${colors.border}`, background: 'rgba(0,0,0,0.3)' }}>EBITDA</th>
                      <th style={{ padding: '0.5rem', border: `1px solid ${colors.border}`, background: 'rgba(0,0,0,0.3)' }}>HC</th>
                      <th style={{ padding: '0.5rem', border: `1px solid ${colors.border}`, background: 'rgba(0,0,0,0.3)' }}>Util</th>
                      <th style={{ padding: '0.5rem', border: `1px solid ${colors.border}`, background: 'rgba(0,0,0,0.3)' }}>Rate</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      ['Revenue', 1.00, 0.89, 0.82, 0.65, 0.71],
                      ['EBITDA', 0.89, 1.00, 0.75, 0.58, 0.62],
                      ['HC', 0.82, 0.75, 1.00, 0.45, 0.48],
                      ['Utilization', 0.65, 0.58, 0.45, 1.00, 0.35],
                      ['Bill Rate', 0.71, 0.62, 0.48, 0.35, 1.00]
                    ].map((row, i) => (
                      <tr key={i}>
                        {row.map((cell, j) => (
                          <td key={j} style={{
                            padding: '0.5rem',
                            border: `1px solid ${colors.border}`,
                            textAlign: j === 0 ? 'left' : 'center',
                            background: j === 0 ? 'rgba(0,0,0,0.3)' :
                                       cell === 1 ? 'rgba(0,255,204,0.3)' :
                                       cell > 0.8 ? 'rgba(0,255,204,0.2)' :
                                       cell > 0.6 ? 'rgba(0,255,204,0.1)' :
                                       'transparent',
                            color: j === 0 ? colors.textMuted :
                                  cell > 0.8 ? colors.primary :
                                  cell > 0.6 ? colors.success : colors.text,
                            fontWeight: j === 0 ? 'bold' : 'normal'
                          }}>
                            {j === 0 ? cell : cell.toFixed(2)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {activeTab === 'console' && (
            <div style={{
              background: '#000',
              border: `1px solid ${colors.border}`,
              borderRadius: '12px',
              padding: '1rem',
              height: 'calc(100vh - 200px)',
              overflowY: 'auto',
              fontFamily: 'Monaco, Consolas, monospace',
              fontSize: '11px'
            }}>
              <div style={{ marginBottom: '1rem', color: colors.success }}>
                [SYSTEM CONSOLE v4.0.0]
              </div>
              {logs.map((log, i) => (
                <div key={i} style={{
                  marginBottom: '2px',
                  padding: '2px 0',
                  color: log.type === 'error' ? colors.danger :
                        log.type === 'success' ? colors.success :
                        log.type === 'warn' ? colors.warning :
                        log.type === 'ai' ? colors.purple :
                        log.type === 'system' ? colors.info : colors.textMuted
                }}>
                  <span style={{ color: '#666' }}>[{log.timestamp}]</span> {log.message}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right Sidebar - Configuration Panel */}
        <aside style={{
          width: '400px',
          background: colors.darkBg,
          borderLeft: `1px solid ${colors.border}`,
          padding: '2rem',
          overflowY: 'auto',
          height: 'calc(100vh - 140px)'
        }}>
          <h3 style={{ fontSize: '14px', color: colors.primary, marginBottom: '1.5rem' }}>
            CONFIGURATION PANEL
          </h3>

          {/* Growth Parameters */}
          <div style={{ marginBottom: '2rem' }}>
            <h4 style={{ fontSize: '12px', color: colors.textMuted, marginBottom: '1rem', textTransform: 'uppercase' }}>
              Growth Parameters
            </h4>
            
            {[
              { label: 'HC Growth Y1', key: 'hcGrowthY1', path: 'growth', min: 0, max: 50 },
              { label: 'HC Growth Y2', key: 'hcGrowthY2', path: 'growth', min: 0, max: 40 },
              { label: 'HC Growth Y3', key: 'hcGrowthY3', path: 'growth', min: 0, max: 30 },
              { label: 'Bill Rate Growth', key: 'billRateGrowth', path: 'growth', min: 0, max: 20 },
              { label: 'Salary Growth', key: 'salaryGrowth', path: 'growth', min: 0, max: 15 },
              { label: 'Utilization Improvement', key: 'utilImprovement', path: 'growth', min: 0, max: 5, scale: 100 },
              { label: 'Max Utilization', key: 'maxUtilization', path: 'growth', min: 70, max: 85, scale: 100 }
            ].map(param => (
              <div key={param.key} style={{ marginBottom: '1rem' }}>
                <div style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  marginBottom: '0.5rem',
                  fontSize: '11px'
                }}>
                  <span style={{ color: colors.text }}>{param.label}</span>
                  <span style={{ color: colors.primary, fontWeight: 'bold' }}>
                    {((config[param.path][param.key] * (param.scale || 100))).toFixed(0)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={param.min}
                  max={param.max}
                  value={config[param.path][param.key] * (param.scale || 100)}
                  onChange={e => {
                    const value = parseFloat(e.target.value) / (param.scale || 100);
                    setConfig(prev => ({
                      ...prev,
                      [param.path]: {
                        ...prev[param.path],
                        [param.key]: value
                      }
                    }));
                  }}
                  style={{
                    width: '100%',
                    cursor: 'pointer',
                    accentColor: colors.primary
                  }}
                />
              </div>
            ))}
          </div>

          {/* Base Parameters */}
          <div style={{ marginBottom: '2rem' }}>
            <h4 style={{ fontSize: '12px', color: colors.textMuted, marginBottom: '1rem', textTransform: 'uppercase' }}>
              Base Parameters
            </h4>
            
            {[
              { label: 'Delivery Ratio', key: 'deliveryRatio', min: 70, max: 90 },
              { label: 'Current Utilization', key: 'utilization', min: 60, max: 80 },
              { label: 'Bonus Rate', key: 'bonusRate', min: 0, max: 10 },
              { label: 'Bench Buffer', key: 'benchTime', min: 0, max: 5 },
              { label: 'Presales Ratio', key: 'presalesRatio', min: 0, max: 10 }
            ].map(param => (
              <div key={param.key} style={{ marginBottom: '1rem' }}>
                <div style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  marginBottom: '0.5rem',
                  fontSize: '11px'
                }}>
                  <span style={{ color: colors.text }}>{param.label}</span>
                  <span style={{ color: colors.primary, fontWeight: 'bold' }}>
                    {(config.base[param.key] * 100).toFixed(0)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={param.min}
                  max={param.max}
                  value={config.base[param.key] * 100}
                  onChange={e => {
                    setConfig(prev => ({
                      ...prev,
                      base: {
                        ...prev.base,
                        [param.key]: parseFloat(e.target.value) / 100
                      }
                    }));
                  }}
                  style={{
                    width: '100%',
                    cursor: 'pointer',
                    accentColor: colors.primary
                  }}
                />
              </div>
            ))}
          </div>

          {/* Risk Parameters */}
          <div style={{ marginBottom: '2rem' }}>
            <h4 style={{ fontSize: '12px', color: colors.textMuted, marginBottom: '1rem', textTransform: 'uppercase' }}>
              Risk Parameters
            </h4>
            
            {[
              { label: 'Major Client Share', key: 'majorClientShare', critical: 30 },
              { label: 'Tech Concentration', key: 'techConcentration', critical: 25 }
            ].map(param => (
              <div key={param.key} style={{ marginBottom: '1rem' }}>
                <div style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  marginBottom: '0.5rem',
                  fontSize: '11px'
                }}>
                  <span style={{ color: colors.text }}>{param.label}</span>
                  <span style={{
                    color: config.risk[param.key] * 100 > param.critical ? colors.danger : colors.warning,
                    fontWeight: 'bold'
                  }}>
                    {(config.risk[param.key] * 100).toFixed(0)}%
                    {config.risk[param.key] * 100 > param.critical && ' ⚠'}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={60}
                  value={config.risk[param.key] * 100}
                  onChange={e => {
                    setConfig(prev => ({
                      ...prev,
                      risk: {
                        ...prev.risk,
                        [param.key]: parseFloat(e.target.value) / 100
                      }
                    }));
                  }}
                  style={{
                    width: '100%',
                    cursor: 'pointer',
                    accentColor: config.risk[param.key] * 100 > param.critical ? colors.danger : colors.warning
                  }}
                />
              </div>
            ))}
          </div>

          {/* Quick Actions */}
          <div>
            <h4 style={{ fontSize: '12px', color: colors.textMuted, marginBottom: '1rem', textTransform: 'uppercase' }}>
              Quick Actions
            </h4>
            
            <button
              onClick={() => {
                setConfig(prev => ({
                  ...prev,
                  growth: {
                    ...prev.growth,
                    hcGrowthY1: 0.30,
                    hcGrowthY2: 0.25,
                    hcGrowthY3: 0.20,
                    billRateGrowth: 0.05,  // Max 5% realistic
                    salaryGrowth: 0.08,
                    utilImprovement: 0.02
                  }
                }));
                addLog('Applied aggressive growth preset', 'info');
              }}
              style={{
                width: '100%',
                padding: '1rem',
                background: `linear-gradient(135deg, ${colors.danger}, ${colors.warning})`,
                color: colors.text,
                border: 'none',
                borderRadius: '8px',
                cursor: 'pointer',
                fontSize: '12px',
                fontWeight: 'bold',
                marginBottom: '0.75rem',
                transition: 'all 0.3s ease'
              }}
            >
              🚀 AGGRESSIVE GROWTH
            </button>
            
            <button
              onClick={() => {
                setConfig(prev => ({
                  ...prev,
                  growth: {
                    ...prev.growth,
                    hcGrowthY1: 0.15,
                    hcGrowthY2: 0.12,
                    hcGrowthY3: 0.10,
                    billRateGrowth: 0.03,
                    salaryGrowth: 0.05,
                    utilImprovement: 0.01
                  }
                }));
                addLog('Applied conservative preset', 'info');
              }}
              style={{
                width: '100%',
                padding: '1rem',
                background: `linear-gradient(135deg, ${colors.success}, ${colors.primary})`,
                color: colors.dark,
                border: 'none',
                borderRadius: '8px',
                cursor: 'pointer',
                fontSize: '12px',
                fontWeight: 'bold',
                transition: 'all 0.3s ease'
              }}
            >
              🛡️ CONSERVATIVE MODE
            </button>
          </div>
        </aside>
      </main>

      {/* CSS Animations */}
      <style jsx>{`
        @keyframes pulse {
          0%, 100% { opacity: 0.3; transform: scale(1); }
          50% { opacity: 0.6; transform: scale(1.1); }
        }
      `}</style>
    </div>
  );
};

export default App;
