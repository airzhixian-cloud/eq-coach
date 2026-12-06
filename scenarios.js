// 内置场景库 (MVP: 20+ 高频场景)
const SCENARIOS = [
  // 职场
  { id: 'work-feedback', cat: '职场', title: '向老板提加薪',
    desc: '入职两年没涨薪,你想和老板谈一次。', persona: '一位务实但预算紧张的中年男性老板,会先关心团队 KPI。', goal: '清晰表达诉求,不卑不亢,争取到具体回应。' },
  { id: 'work-conflict', cat: '职场', title: '和拖延的同事沟通',
    desc: '同事总是拖你项目的进度。', persona: '一位防御心很强、容易情绪化的同事,被批评会找借口。', goal: '不指责对方,达成可执行的协作方案。' },
  { id: 'work-reject', cat: '职场', title: '拒绝老板的额外加班',
    desc: '老板临时让你周末赶活,你已经精疲力尽。', persona: '一位习惯压榨、说话委婉但施压的老板。', goal: '坚定但不破坏关系地拒绝。' },
  { id: 'work-feedback-give', cat: '职场', title: '给下属负面反馈',
    desc: '下属交付质量在下降,你需要谈话。', persona: '一位敏感、自尊心强的年轻下属。', goal: '让对方接受问题但不打击信心。' },

  // 亲密关系
  { id: 'love-fight', cat: '亲密关系', title: '伴侣冷战后破冰',
    desc: '因为一点小事和伴侣冷战 2 天了。', persona: '一位习惯回避冲突、嘴硬心软的伴侣。', goal: '主动靠近,让对方愿意打开心扉。' },
  { id: 'love-needs', cat: '亲密关系', title: '表达没被满足的需求',
    desc: '伴侣最近忽略了你,你想说但不想吵架。', persona: '一位忙碌、容易把"提需求"听成"指责"的伴侣。', goal: '用非暴力沟通表达需求。' },
  { id: 'love-ex', cat: '亲密关系', title: '和伴侣谈前任话题',
    desc: '伴侣对你过去的恋情感到不安。', persona: '一位安全感不足、需要被安抚的伴侣。', goal: '坦诚但有边界地回应。' },

  // 家庭
  { id: 'family-parents', cat: '家庭', title: '回应父母催婚',
    desc: '过年回家被父母轮番催婚。', persona: '一位关心你但用控制方式表达的母亲。', goal: '不冷漠也不妥协,清晰表达自己的人生节奏。' },
  { id: 'family-money', cat: '家庭', title: '拒绝亲戚借钱',
    desc: '远房亲戚开口要借一笔大钱。', persona: '一位道德绑架式、用"亲情"施压的亲戚。', goal: '礼貌而坚决地拒绝。' },
  { id: 'family-kid', cat: '家庭', title: '和叛逆期的孩子沟通',
    desc: '青春期孩子不愿和你说话。', persona: '一位 15 岁、戒备心很强的孩子。', goal: '让孩子愿意开口,不再用命令口吻。' },

  // 社交
  { id: 'social-icebreak', cat: '社交', title: '陌生场合破冰',
    desc: '行业聚会,你想认识一位前辈。', persona: '一位看起来高冷、其实健谈的行业大佬。', goal: '自然地打开对话,留下好印象。' },
  { id: 'social-reject', cate: '社交', cat: '社交', title: '拒绝朋友的邀请',
    desc: '朋友约周末出游,但你只想休息。', persona: '一位热情、容易把拒绝当疏远的朋友。', goal: '拒绝同时不伤感情。' },
  { id: 'social-gossip', cat: '社交', title: '回应别人的八卦',
    desc: '同事拉你一起吐槽另一位同事。', persona: '一位八卦欲很强、喜欢拉队友的同事。', goal: '不参与又不显得清高。' },

  // 冲突 / 谈判
  { id: 'conflict-customer', cat: '冲突', title: '安抚愤怒的客户',
    desc: '客户因为产品问题情绪爆炸。', persona: '一位被点燃情绪、说话攻击性强的客户。', goal: '先安抚再解决,降低对方情绪。' },
  { id: 'conflict-roommate', cat: '冲突', title: '室友卫生问题',
    desc: '室友很久不打扫,你忍不下去了。', persona: '一位玻璃心、被说几句就摆脸的室友。', goal: '把诉求说清楚但不破坏关系。' },
  { id: 'negotiation-rent', cat: '冲突', title: '和房东谈降租',
    desc: '续约时你想谈降租 10%。', persona: '一位精明、强调市场行情的房东。', goal: '基于事实争取到优惠。' },

  // 自我 / 安慰
  { id: 'comfort-friend', cat: '安慰他人', title: '安慰失恋的朋友',
    desc: '朋友刚分手,正处于崩溃中。', persona: '一位悲伤、需要被听见而不是被建议的朋友。', goal: '提供情感支持,不急着给方案。' },
  { id: 'comfort-loss', cat: '安慰他人', title: '安慰失去亲人的同事',
    desc: '同事家人去世,你不知道怎么开口。', persona: '一位克制悲伤、不想被过度关心的同事。', goal: '表达共情而不踩雷。' },

  // 自定义
  { id: 'custom', cat: '自定义', title: '➕ 自定义场景',
    desc: '点击后输入你自己的场景与目标。', persona: '', goal: '' },
];
