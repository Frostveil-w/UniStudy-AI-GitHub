// 力学与热学的通用公式和适用条件。仅在正文检索成功后使用，书名、页码均不参与匹配。
export const physicsCards = [
  {
    title: "匀加速直线运动",
    formula:
      "v=v_0+at,\\quad \\Delta x=v_0t+\\frac{1}{2}at^2,\\quad v^2-v_0^2=2a\\Delta x",
    hint: "先规定正方向。位移和速度都带符号，往返时分段求路程。",
    related: ["初始条件", "直线", "加速度"],
  },
  {
    title: "圆周运动",
    formula:
      "v=R\\omega,\\quad a_t=R\\alpha,\\quad a_n=\\frac{v^2}{R}=R\\omega^2",
    hint: "切向分量改变速率，法向分量指向圆心。匀速时仍有法向加速度。",
    related: ["角速度", "法向加速度", "切向加速度"],
  },
  {
    title: "牛顿第二定律",
    formula:
      "\\sum\\mathbf{F}=\\frac{d\\mathbf{p}}{dt}=m\\mathbf{a},\\qquad \\sum F_n=m\\frac{v^2}{R}",
    hint: "惯性系中物体质量恒定时用 ma。向心力是合力的法向分量。",
    related: ["当m为常量", "力的叠加", "f=ma"],
  },
  {
    title: "静摩擦与滑动摩擦",
    formula: "0\\leq f_s\\leq\\mu_s N,\\qquad f_k=\\mu_k N",
    hint: "先按无相对滑动求所需静摩擦力，再与最大静摩擦力比较。",
    related: ["摩擦系数", "摩擦力"],
  },
  {
    title: "冲量与动量守恒",
    formula:
      "\\Delta\\mathbf{P}=\\int_{t_1}^{t_2}\\mathbf{F}_{\\rm ext}\\,dt,\\qquad F_{{\\rm ext},x}=0\\ \\Rightarrow\\ P_x=\\mathrm{const}",
    hint: "先选系统。沿某方向合外力为零，该方向的总动量就守恒。",
    related: ["合外力为零", "动量定理", "动量增量"],
  },
  {
    title: "角动量与力矩",
    formula:
      "\\mathbf{L}=\\mathbf{r}\\times\\mathbf{p},\\qquad \\mathbf{M}_{\\rm ext}=\\frac{d\\mathbf{L}}{dt}",
    hint: "相对同一固定点计算。合外力矩为零时，系统角动量守恒。",
    related: ["同一定点", "质点的角动量定理", "合外力矩", "角动量定理"],
  },
  {
    title: "动能定理与势能",
    formula:
      "A_{\\rm net}=\\Delta E_k,\\quad A_{\\rm con}=-\\Delta E_p,\\quad E_{p,g}=mgh,\\quad E_{p,s}=\\frac{1}{2}kx^2",
    hint: "合力做功看动能变化，保守力做正功时对应势能减小。",
    related: ["保守力", "重力势能", "弹性势能"],
  },
  {
    title: "连续性方程与伯努利方程",
    formula:
      "S_1v_1=S_2v_2,\\qquad p+\\frac{1}{2}\\rho v^2+\\rho gh=\\mathrm{const}",
    hint: "理想不可压缩流体定常流动，沿同一流线比较两点的压强。",
    related: ["理想流体", "不可压缩", "流量"],
  },
  {
    title: "转动惯量与平行轴定理",
    formula: "J=\\int r_\\perp^2\\,dm,\\qquad J=J_C+md^2",
    hint: "两轴平行，间距为 d，其中一轴过质心。积分取质元到转轴的垂距。",
    related: ["转轴", "质心", "转动动能"],
  },
  {
    title: "定轴转动",
    formula:
      "M_z=J\\alpha,\\qquad L_z=J\\omega,\\qquad E_k=\\frac{1}{2}J\\omega^2",
    hint: "先定转轴和正向，只计外力矩沿转轴的分量。",
    related: ["转动惯量", "力矩", "转动动能"],
  },
  {
    title: "简谐振动",
    formula:
      "x=A\\cos(\\omega t+\\varphi),\\quad a=-\\omega^2x,\\quad A^2=x_0^2+\\frac{v_0^2}{\\omega^2}",
    hint: "平衡点处速率最大，端点处加速度的绝对值最大。",
    related: ["角频率", "初相", "振幅"],
  },
  {
    title: "弹簧振子与单摆",
    formula:
      "T_{\\rm spring}=2\\pi\\sqrt{\\frac{m}{k}},\\qquad T_{\\rm pendulum}=2\\pi\\sqrt{\\frac{\\ell}{g}}",
    hint: "单摆周期公式仅适用于小角度摆动，摆长量到摆球质心。",
    related: ["摆长", "小摆角", "劲度系数"],
  },
  {
    title: "平面简谐波",
    formula:
      "y=A\\cos(\\omega t-kx+\\varphi),\\quad k=\\frac{2\\pi}{\\lambda},\\quad u=\\lambda\\nu",
    hint: "沿 x 正向传播取负号。质点振动速度是位移对时间的偏导。",
    related: ["波函数", "波长", "相速度"],
  },
  {
    title: "驻波",
    formula:
      "y=2A\\cos(kx)\\cos(\\omega t),\\qquad \\Delta x_{\\rm node}=\\frac{\\lambda}{2}",
    hint: "相邻波节间距为半波长，波节到最近波腹为四分之一波长。",
    related: ["波节", "波腹", "叠加"],
  },
  {
    title: "时间膨胀与长度收缩",
    formula:
      "\\gamma=\\frac{1}{\\sqrt{1-v^2/c^2}},\\qquad \\Delta t=\\gamma\\Delta\\tau,\\qquad \\ell=\\frac{\\ell_0}{\\gamma}",
    hint: "同地测固有时。长度仅沿运动方向收缩，须同时测两端位置。",
    related: ["固有时", "固有长度", "洛伦兹变换"],
  },
  {
    title: "相对论动量与能量",
    formula:
      "\\mathbf{p}=\\gamma m_0\\mathbf{v},\\quad E_k=(\\gamma-1)m_0c^2,\\quad E^2=p^2c^2+m_0^2c^4",
    hint: "能量与动量关系式中的 E 是总能量，包含静能。",
    related: ["静质量", "相对论动能", "相对论能量"],
  },
  {
    title: "理想气体状态方程",
    formula:
      "pV=\\nu RT=NkT,\\qquad \\nu=\\frac{m}{M},\\qquad N=\\nu N_{\\rm A}",
    hint: "取绝对压强、热力学温度。ν 是物质的量，N 是分子数。",
    related: ["摩尔质量", "摩尔数", "平衡态"],
  },
  {
    title: "能量均分与内能",
    formula:
      "\\overline{\\varepsilon_t}=\\frac{3}{2}kT,\\qquad E=\\frac{i}{2}\\nu RT",
    hint: "单原子分子取 3 个自由度，刚性双原子分子取 5 个。",
    related: ["自由度", "平均动能", "理想气体"],
  },
  {
    title: "三种统计速率",
    formula:
      "v_p=\\sqrt{\\frac{2RT}{M}}<\\bar v=\\sqrt{\\frac{8RT}{\\pi M}}<v_{\\rm rms}=\\sqrt{\\frac{3RT}{M}}",
    hint: "最概然、平均、方均根速率依次增大。摩尔质量用 kg/mol。",
    related: ["速率分布", "麦克斯韦", "分子"],
  },
  {
    title: "热力学第一定律",
    formula:
      "Q=\\Delta E+A,\\qquad A=\\int_{V_1}^{V_2}p\\,dV,\\qquad \\Delta E=\\nu C_{V,m}\\Delta T",
    hint: "吸热、对外做功取正。准静态过程用积分，末式取定热容理想气体。",
    related: ["热量", "体积功", "准静态"],
  },
  {
    title: "摩尔热容与绝热过程",
    formula:
      "C_{p,m}-C_{V,m}=R,\\quad \\gamma=\\frac{C_{p,m}}{C_{V,m}},\\quad pV^\\gamma=\\mathrm{const}",
    hint: "绝热时 Q = 0。末式要求理想气体准静态绝热且热容比恒定。",
    related: ["理想气体", "迈耶公式", "比热比"],
  },
  {
    title: "热机效率与卡诺循环",
    formula:
      "\\eta=\\frac{A}{Q_1}=1-\\frac{Q_2}{Q_1},\\qquad \\eta_{\\rm C}=1-\\frac{T_2}{T_1}",
    hint: "放热量取正值。相同高、低温热源下，卡诺效率为上限。",
    related: ["热库", "正循环", "逆循环"],
  },
  {
    title: "熵与熵增加原理",
    formula: "S=k\\ln\\Omega,\\qquad \\Delta S_{\\rm isolated}\\geq 0",
    hint: "孤立系统经历可逆过程时熵不变，经历不可逆过程时熵增加。",
    related: ["孤立系", "微观状态", "可逆过程"],
  },
  {
    title: "克劳修斯熵公式",
    formula:
      "\\Delta S=\\int_1^2\\frac{\\delta Q_{\\rm rev}}{T},\\qquad \\Delta S_{\\rm isothermal,rev}=\\frac{Q_{\\rm rev}}{T}",
    hint: "熵是状态量。不可逆时改用连接相同初末态的可逆路径计算。",
    related: ["可逆过程", "态函数", "熵增加原理"],
  },
];
