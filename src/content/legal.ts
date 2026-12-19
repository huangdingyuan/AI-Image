import type { SupportedLocale } from "@/config/product";

export type LegalSection = {
  heading: string;
  paragraphs?: string[];
  bullets?: string[];
};

export type LegalDocument = {
  title: string;
  updatedLabel: string;
  updated: string;
  summary: string;
  sections: LegalSection[];
  privacyLink: string;
  termsLink: string;
  backToApp: string;
};

const termsEn: LegalDocument = {
  title: "Terms of Service",
  updatedLabel: "Last updated",
  updated: "December 19, 2026",
  summary:
    "These terms govern your use of AI Image Generator, including the prompt workspace, enabled templates, private works gallery, account tools, and any free credits made available by the service.",
  privacyLink: "Privacy Policy",
  termsLink: "Terms of Service",
  backToApp: "Return to the generator",
  sections: [
    {
      heading: "1. Acceptance and eligibility",
      paragraphs: [
        "By creating an account or using AI Image Generator, you agree to these Terms of Service and the Privacy Policy. If you do not agree, do not use the service.",
        "You must be legally able to enter into a binding agreement where you live. If you use the service for an organization, you represent that you have authority to accept these terms for that organization.",
      ],
    },
    {
      heading: "2. The service",
      paragraphs: [
        "AI Image Generator converts text prompts into generated images. The service may apply a template prompt prefix and aspect ratio, store generated images in your private account, show generation status, refund credits for failed items, and provide download and deletion controls.",
        "The service is provided as a software tool. Generated images may be inaccurate, unexpected, incomplete, or unsuitable for a particular purpose. You are responsible for reviewing outputs before relying on or publishing them.",
      ],
    },
    {
      heading: "3. Accounts and security",
      paragraphs: [
        "You must provide a valid email address and keep your password confidential. Email verification is required before generation, and welcome credits are added only after the verified account flow completes.",
        "You are responsible for activity under your account. Tell us promptly if you believe your account or password has been compromised. We may require you to sign in again before sensitive actions such as account deletion.",
      ],
    },
    {
      heading: "4. Credits and availability of generations",
      paragraphs: [
        "New verified accounts receive 30 welcome credits. Each requested image currently costs one credit. Failed generation items are refunded once, and refunds are recorded in the read-only credit ledger.",
        "Credits are a limited usage allowance inside the service. They have no cash value, are not transferable, and cannot be redeemed for money. We do not offer paid credit purchases in this version of the service.",
        "Generation depends on capacity, provider availability, and safety systems. We do not guarantee that every prompt will produce an image or that a particular model, style, speed, or result will remain available.",
      ],
    },
    {
      heading: "5. Prompts and acceptable use",
      paragraphs: [
        "You keep whatever rights you have in the prompts you submit. You grant us the limited permission needed to process, transmit, store, and display those prompts solely to operate the service for you.",
        "You must not use the service to create or distribute unlawful content, sexually exploit minors, facilitate violence, threaten or harass others, infringe intellectual property, violate privacy, impersonate a person in a deceptive way, bypass access controls, probe the service, submit malware, or generate content that violates applicable law.",
        "We may reject a prompt, stop a generation, or restrict an account when we reasonably believe content or behavior creates a legal, security, or abuse risk. Do not use the service to make high-impact decisions about people, including employment, housing, credit, healthcare, education, or legal eligibility.",
      ],
    },
    {
      heading: "6. Generated content and ownership",
      paragraphs: [
        "As between you and us, you may use generated images created from your prompts for personal or commercial purposes, subject to these terms and any rights held by third parties. We do not promise that generated images are unique or that any copyright or other right will subsist in them.",
        "You are responsible for ensuring that your use of a generated image is lawful, does not infringe another person's rights, and accurately indicates AI involvement where disclosure is required. Templates, interface design, branding, and service software remain our property or the property of our licensors.",
      ],
    },
    {
      heading: "7. Third-party processing",
      paragraphs: [
        "The service uses infrastructure and model providers to deliver generation, storage, email, security, rate limiting, and operational monitoring. Their processing is described in the Privacy Policy. Third-party services may have their own terms and may fail or change independently of us.",
      ],
    },
    {
      heading: "8. Private works and deletion",
      paragraphs: [
        "Generated works are private to the account that created them. Protected preview and download routes verify both your session and ownership. Storage object keys, provider task identifiers, and raw infrastructure errors are not exposed to users.",
        "Deleting a work removes it from your gallery and schedules private storage for cleanup. Account deletion cancels active items, refunds eligible credits, removes sessions, anonymizes your identity, soft-deletes works, and queues cleanup. Some records may remain in deidentified form where necessary for credit integrity, fraud prevention, dispute handling, or legal compliance.",
      ],
    },
    {
      heading: "9. Service changes and termination",
      paragraphs: [
        "We may maintain, update, limit, suspend, or discontinue all or part of the service. Where practical, we will give reasonable notice of material changes that significantly reduce functionality.",
        "You may stop using the service at any time and may delete your account from the Account page. We may suspend or terminate access if you materially breach these terms, create a security or abuse risk, or if continued operation would be unlawful.",
      ],
    },
    {
      heading: "10. Disclaimers",
      paragraphs: [
        'To the maximum extent permitted by law, the service is provided "as is" and "as available." We disclaim implied warranties of merchantability, fitness for a particular purpose, non-infringement, accuracy, and uninterrupted or error-free operation.',
        "Nothing in these terms excludes a warranty or consumer right that cannot lawfully be excluded. If mandatory law gives you additional rights, those rights apply in addition to these terms.",
      ],
    },
    {
      heading: "11. Limitation of liability",
      paragraphs: [
        "To the maximum extent permitted by law, we will not be liable for indirect, incidental, special, consequential, exemplary, or punitive damages, or for lost profits, revenue, goodwill, data, or business opportunities arising from or related to the service.",
        "Our total liability for all claims relating to the service will not exceed the greater of the amount you paid us for the service in the twelve months before the event giving rise to liability or USD 50. This limit does not apply where liability cannot lawfully be limited.",
      ],
    },
    {
      heading: "12. General terms",
      paragraphs: [
        "If any provision is found unenforceable, it will be limited only to the extent necessary and the remaining provisions will continue in effect. A failure to enforce a provision is not a waiver. You may not assign these terms without our consent; we may assign them as part of a merger, acquisition, reorganization, or transfer of the service.",
        "These terms are governed by the laws applicable to the operator's principal place of business, without depriving you of mandatory protections in your country of residence. Disputes must first be raised with us so that we can try to resolve them informally.",
      ],
    },
    {
      heading: "13. Contact",
      paragraphs: [
        "Questions about these terms, generated content, or account termination can be sent to support@ai-image-generator.app. Include the email address associated with your account so we can locate the relevant record without asking for your password.",
      ],
    },
  ],
};

const termsZh: LegalDocument = {
  title: "服务条款",
  updatedLabel: "最后更新",
  updated: "2026 年 12 月 19 日",
  summary:
    "本条款适用于你对 AI 图片生成服务的使用，包括提示词工作台、已启用模板、私有作品画廊、账号工具，以及服务提供的免费额度。",
  privacyLink: "隐私政策",
  termsLink: "服务条款",
  backToApp: "返回生成工作台",
  sections: [
    {
      heading: "1. 接受条款与使用资格",
      paragraphs: [
        "创建账号或使用 AI 图片生成服务，即表示你同意本服务条款和隐私政策。如果你不同意，请勿使用本服务。",
        "你必须具备在你所在地区订立有约束力协议的法律能力。如果你代表组织使用本服务，则表示你有权代表该组织接受本条款。",
      ],
    },
    {
      heading: "2. 服务内容",
      paragraphs: [
        "AI 图片生成服务将文字提示转换为生成图片。服务可以套用模板前缀与图片比例、在私有账号中保存生成结果、展示任务状态、为失败项退回额度，并提供下载与删除控制。",
        "本服务仅作为软件工具提供。生成图片可能不准确、不符合预期、不完整，或不适合特定用途。在依赖或发布生成内容前，你有责任自行审查。",
      ],
    },
    {
      heading: "3. 账号与安全",
      paragraphs: [
        "你必须提供有效的邮箱地址并妥善保管密码。生成图片前必须完成邮箱验证；欢迎额度仅会在已验证账号流程完成后加入。",
        "你需要对账号下发生的活动负责。如果你认为账号或密码已被他人获取，请及时通知我们。对于删除账号等敏感操作，我们可能要求你重新登录以建立近期会话。",
      ],
    },
    {
      heading: "4. 额度与生成可用性",
      paragraphs: [
        "完成邮箱验证的新账号可获得 30 个欢迎额度。目前每张请求图片消耗 1 个额度。失败的生成项只退回一次额度，并记录在只读额度流水中。",
        "额度是服务内的有限使用量，不具有现金价值，不可转让，也不能兑换为货币。当前版本不提供付费购买额度的功能。",
        "生成结果取决于容量、模型服务可用性和安全系统。我们不保证每条提示都能生成图片，也不保证特定模型、风格、速度或结果会持续可用。",
      ],
    },
    {
      heading: "5. 提示词与可接受使用",
      paragraphs: [
        "你对提交的提示词保留你原本拥有的权利。你仅授予我们为向你提供服务而处理、传输、保存和展示这些提示词所必需的有限许可。",
        "你不得使用本服务生成或传播违法内容、对未成年人进行性剥削、协助暴力、威胁或骚扰他人、侵犯知识产权、侵害隐私、以欺骗方式冒充他人、绕过访问控制、探测服务、提交恶意软件，或生成违反适用法律的内容。",
        "当我们合理认为内容或行为带来法律、安全或滥用风险时，可以拒绝提示词、停止生成或限制账号。不得利用本服务对个人作出就业、住房、信贷、医疗、教育或法律资格等高风险决定。",
      ],
    },
    {
      heading: "6. 生成内容与权利归属",
      paragraphs: [
        "在你与我们之间，你可以基于自己的提示词产生的生成图片用于个人或商业目的，但须遵守本条款及第三方可能拥有的权利。我们不承诺生成图片具有唯一性，也不承诺其必然产生著作权或其他权利。",
        "你有责任确保对生成图片的使用合法、不侵犯他人权利，并在法律要求时如实说明内容由 AI 生成。模板、界面设计、品牌和服务软件仍归我们或我们的许可方所有。",
      ],
    },
    {
      heading: "7. 第三方处理",
      paragraphs: [
        "本服务使用基础设施和模型提供方完成图片生成、存储、邮件、安全、限流和运行监控。相关处理方式见隐私政策。第三方服务适用其自身条款，并可能独立于我们发生故障或变更。",
      ],
    },
    {
      heading: "8. 私有作品与删除",
      paragraphs: [
        "生成作品仅对创建它的账号私有开放。受保护的预览和下载路由会同时检查你的会话与所有权。存储对象键、服务商任务标识和原始基础设施错误不会向用户暴露。",
        "删除作品会将其从画廊移除，并安排清理私有存储。删除账号会取消进行中的任务、退回符合条件的额度、移除会话、匿名化身份、软删除作品并排队清理。为维护额度完整性、防止欺诈、处理争议或遵守法律，部分记录可能以去标识化形式保留。",
      ],
    },
    {
      heading: "9. 服务变更与终止",
      paragraphs: [
        "我们可以维护、更新、限制、暂停或终止全部或部分服务。若重大变更会显著减少功能，我们会在合理可行时提前通知。",
        "你可以随时停止使用服务，并可在个人中心删除账号。如果你严重违反本条款、造成安全或滥用风险，或继续提供服务将违反法律，我们可以暂停或终止访问。",
      ],
    },
    {
      heading: "10. 免责声明",
      paragraphs: [
        "在法律允许的最大范围内，服务按“现状”和“可用”状态提供。我们否认适销性、特定用途适用性、不侵权、准确性以及不间断或无错误运行的默示保证。",
        "本条款不排除任何依法不得排除的保证或消费者权利。如果强制性法律赋予你额外权利，该等权利与本条款一并适用。",
      ],
    },
    {
      heading: "11. 责任限制",
      paragraphs: [
        "在法律允许的最大范围内，我们不对因服务产生或相关的间接、附带、特殊、后果性、示范性或惩罚性损害负责，也不对利润、收入、商誉、数据或商业机会损失负责。",
        "对于与服务有关的全部索赔，我们的总责任不超过你就该服务在过去十二个月内实际向我们支付的金额与 50 美元中的较高者。依法不得限制责任的情形不适用本限制。",
      ],
    },
    {
      heading: "12. 一般条款",
      paragraphs: [
        "如果任何条款被认定不可执行，将在必要范围内限制或删除该条款，其余条款继续有效。未执行某项条款不构成放弃。未经我们同意，你不得转让本条款；我们可在合并、收购、重组或服务转让时转让本条款。",
        "本条款适用运营方主要营业地所在司法辖区的法律，但不剥夺你居住国强制性保护。发生争议时，请先联系我们，以便尝试友好解决。",
      ],
    },
    {
      heading: "13. 联系方式",
      paragraphs: [
        "如对本条款、生成内容或账号终止有疑问，可发送邮件至 support@ai-image-generator.app。请附上与你账号关联的邮箱地址，以便我们定位记录；我们不会通过邮件索要你的密码。",
      ],
    },
  ],
};

const privacyEn: LegalDocument = {
  title: "Privacy Policy",
  updatedLabel: "Last updated",
  updated: "December 19, 2026",
  summary:
    "This policy explains what information AI Image Generator collects, why we use it, who processes it, how long we keep it, and the choices and rights available to you.",
  privacyLink: "Privacy Policy",
  termsLink: "Terms of Service",
  backToApp: "Return to the generator",
  sections: [
    {
      heading: "1. Scope and contact",
      paragraphs: [
        "This Privacy Policy applies to the AI Image Generator website, generation workspace, template gallery, private works, authentication, account tools, and related emails. The service operator is the controller responsible for the personal information described here.",
        "Privacy questions or requests can be sent to privacy@ai-image-generator.app. We may need to verify that you control the account before completing a request.",
      ],
    },
    {
      heading: "2. Information we collect",
      bullets: [
        "Account information: name, email address, hashed password, verification state, locale preference, role, account timestamps, and disabled or anonymized status.",
        "Generation content: prompts, selected template, requested image count and aspect ratio, generation status, safe error codes, refund state, and generated images.",
        "Credit records: wallet balance, transactions, amounts, balance after each change, reference identifiers, and idempotency keys needed to prevent duplicate charges or refunds.",
        "Technical and security information: session records, IP address, user agent, request timing, rate-limit signals, security events, and operational diagnostics.",
        "Communications: support messages, verification emails, password-reset requests, and delivery status.",
      ],
    },
    {
      heading: "3. Why we use information",
      paragraphs: [
        "We use account data to create and authenticate your account, verify your email, apply your language preference, protect sessions, and let you manage or delete your account.",
        "We use prompts, generation metadata, works, and credit records to submit generation jobs, show status, deliver private previews and downloads, refund failed items exactly once, and keep an accurate read-only ledger.",
        "We use technical and security data to prevent abuse, enforce rate limits, investigate failures, protect the service, and maintain reliability. We use communication data to answer requests and send transactional messages you trigger.",
      ],
    },
    {
      heading: "4. Legal bases",
      paragraphs: [
        "Where data protection law requires a legal basis, we process information to perform our contract with you, take steps you request before entering a contract, comply with legal obligations, pursue legitimate interests such as security and service reliability, and act on your consent where consent is required.",
        "You can withdraw consent at any time where processing relies on consent. Withdrawal does not affect processing that was lawful before withdrawal.",
      ],
    },
    {
      heading: "5. Cookies and browser storage",
      paragraphs: [
        "We use an essential, HTTP-only session cookie to keep you signed in. We use sessionStorage to preserve an unfinished generation draft while you move through sign-in and return to the generator.",
        "We do not use advertising cookies or sell personal information. Account deletion clears the active session cookie; browser caches or local files not controlled by the service may need to be cleared separately.",
      ],
    },
    {
      heading: "6. Service providers and disclosures",
      paragraphs: [
        "We share only the information needed for providers to perform services for us. Current categories include Cloudflare R2 for private and public object storage, Alibaba Qwen for image generation, Resend for transactional email, Upstash for rate limiting, Inngest for durable workflow execution, and Sentry for error monitoring when configured.",
        "Providers process information under contractual and security obligations and are not authorized to use it for their own advertising. We may disclose information if required by law, to protect rights and safety, as part of a merger or transfer, or with your direction.",
      ],
    },
    {
      heading: "7. Retention and deletion",
      paragraphs: [
        "We keep account and work information while your account is active and as needed to provide the service. Works you delete are soft-deleted immediately, removed from gallery access, and queued for storage cleanup.",
        "When you delete your account, we cancel active jobs, refund eligible credits, remove all sessions, disable and anonymize identity fields, soft-delete works, and queue cleanup. We retain deidentified credit and integrity records only as needed to prevent duplicate refunds, detect fraud, resolve disputes, or meet legal obligations. Verification and reset tokens tied to the account are removed.",
        "Operational logs and backups expire on configured retention schedules. Residual copies may persist for a limited period before being overwritten or deleted through normal infrastructure cycles.",
      ],
    },
    {
      heading: "8. Security",
      paragraphs: [
        "We use private object storage, owner-scoped access checks, signed short-lived download links, session controls, password hashing through Better Auth, rate limiting, validation, and least-privilege server access. Private images are never placed in the public template bucket.",
        "No system is perfectly secure. If you believe your account or a work has been exposed, contact privacy@ai-image-generator.app promptly and change your password.",
      ],
    },
    {
      heading: "9. Your rights and choices",
      paragraphs: [
        "Depending on where you live, you may request access, correction, deletion, restriction, portability, or objection to processing, and you may withdraw consent. You can update your locale and delete individual works in the product, and you can delete your account from the Account page.",
        "You may also complain to your local data protection authority. We will respond within the period required by applicable law and may verify your identity before acting on sensitive requests.",
      ],
    },
    {
      heading: "10. Children",
      paragraphs: [
        "The service is not directed to children under 13, and we do not knowingly collect personal information from them. If local law sets a higher age for digital consent, that age applies. Contact us if you believe a child created an account so we can investigate and remove it.",
      ],
    },
    {
      heading: "11. International processing",
      paragraphs: [
        "Our providers may process information in countries other than your own. Where required, we use contractual safeguards and provider security terms for international transfers. You can contact us for information about the safeguards used for your region.",
      ],
    },
    {
      heading: "12. Changes to this policy",
      paragraphs: [
        "We may update this policy when the service, providers, or legal requirements change. We will revise the date above and provide additional notice for material changes where required. Continued use after an effective update means you have reviewed the revised policy.",
      ],
    },
    {
      heading: "13. Contact",
      paragraphs: [
        "Send privacy requests or questions to privacy@ai-image-generator.app. For account or service issues, contact support@ai-image-generator.app. Never include your password in a support message.",
      ],
    },
  ],
};

const privacyZh: LegalDocument = {
  title: "隐私政策",
  updatedLabel: "最后更新",
  updated: "2026 年 12 月 19 日",
  summary:
    "本政策说明 AI 图片生成服务收集哪些信息、为何使用、由谁处理、保存多久，以及你可以作出的选择和享有的权利。",
  privacyLink: "隐私政策",
  termsLink: "服务条款",
  backToApp: "返回生成工作台",
  sections: [
    {
      heading: "1. 适用范围与联系方式",
      paragraphs: [
        "本隐私政策适用于 AI 图片生成网站、生成工作台、模板画廊、私有作品、身份验证、账号工具及相关邮件。服务运营方是此处所述个人信息的控制者。",
        "隐私问题或请求可发送至 privacy@ai-image-generator.app。在处理敏感请求前，我们可能需要验证你对该账号的控制权。",
      ],
    },
    {
      heading: "2. 我们收集的信息",
      bullets: [
        "账号信息：姓名、邮箱地址、加密后的密码、验证状态、语言偏好、角色、账号时间信息，以及禁用或匿名化状态。",
        "生成内容：提示词、所选模板、请求图片数量与比例、生成状态、安全错误代码、退款状态及生成图片。",
        "额度记录：余额、交易、变动数量、每次变动后的余额、关联标识，以及防止重复扣费或退款的幂等键。",
        "技术与安全信息：会话记录、IP 地址、浏览器标识、请求时间、限流信号、安全事件及运行诊断信息。",
        "沟通信息：支持消息、验证邮件、密码重置请求及投递状态。",
      ],
    },
    {
      heading: "3. 信息用途",
      paragraphs: [
        "我们使用账号数据创建和验证账号、验证邮箱、应用语言偏好、保护会话，并让你管理或删除账号。",
        "我们使用提示词、生成元数据、作品与额度记录提交生成任务、展示状态、提供私有预览和下载、确保失败项只退款一次，并维护准确的只读流水。",
        "我们使用技术与安全数据防止滥用、执行限流、调查故障、保护服务并维持可靠性。我们使用沟通数据答复请求并发送由你触发的交易性邮件。",
      ],
    },
    {
      heading: "4. 处理依据",
      paragraphs: [
        "在法律要求处理依据的地区，我们基于履行与你之间的合同、按你的请求在订立合同前采取措施、遵守法律义务、维护安全与服务可靠性等合法利益，以及在需要时取得你的同意来处理信息。",
        "如果处理基于同意，你可以随时撤回。撤回不影响撤回前已经合法进行的处理。",
      ],
    },
    {
      heading: "5. Cookie 与浏览器存储",
      paragraphs: [
        "我们使用必要的 HTTP-only 会话 Cookie 保持登录状态。我们使用 sessionStorage 在你前往登录并返回生成器期间保留未提交的生成草稿。",
        "我们不使用广告 Cookie，也不出售个人信息。删除账号会清除当前会话 Cookie；不由服务控制的浏览器缓存或本地文件可能需要你另行清除。",
      ],
    },
    {
      heading: "6. 服务提供方与披露",
      paragraphs: [
        "我们仅向服务提供方提供其代表我们履行服务所需的信息。当前类别包括：Cloudflare R2 用于私有与公共对象存储、阿里云通义千问用于图片生成、Resend 用于交易邮件、Upstash 用于限流、Inngest 用于持久化工作流，以及在配置时使用 Sentry 进行错误监控。",
        "服务提供方须按合同与安全义务处理信息，不得将其用于自身广告。在法律要求、保护权利与安全、合并或业务转让，或经你指示时，我们可能披露信息。",
      ],
    },
    {
      heading: "7. 保存与删除",
      paragraphs: [
        "账号有效期间以及为提供服务所需期间，我们会保存账号与作品信息。你删除的作品会立即被软删除、失去画廊访问权限，并进入存储清理队列。",
        "删除账号时，我们会取消进行中的任务、退回符合条件的额度、移除所有会话、禁用并匿名化身份字段、软删除作品并排队清理。我们仅在防止重复退款、发现欺诈、解决争议或履行法律义务所需时保留去标识化额度与完整性记录。与该账号相关的验证和重置令牌会被删除。",
        "运行日志与备份按照配置的保留周期过期。在正常基础设施循环覆盖或删除前，残留副本可能短期存在。",
      ],
    },
    {
      heading: "8. 安全措施",
      paragraphs: [
        "我们使用私有对象存储、按所有者校验的访问控制、短时有效的签名下载链接、会话控制、Better Auth 密码哈希、限流、输入校验和最小权限服务访问。私有图片绝不会放入公共模板存储桶。",
        "任何系统都无法做到绝对安全。如果你认为账号或作品已经泄露，请立即联系 privacy@ai-image-generator.app 并修改密码。",
      ],
    },
    {
      heading: "9. 你的权利与选择",
      paragraphs: [
        "根据你所在地区，你可以请求访问、更正、删除、限制处理、可携带或反对处理，也可以撤回同意。你可以在产品内更新语言、删除单张作品，并可在个人中心删除账号。",
        "你也可以向当地数据保护机构投诉。我们会在适用法律要求的期限内答复，并可能在处理敏感请求前核实身份。",
      ],
    },
    {
      heading: "10. 儿童",
      paragraphs: [
        "本服务不面向 13 岁以下儿童，我们不会明知而收集其个人信息。如果当地法律对数字同意设定更高年龄，则适用该年龄。如果你认为儿童创建了账号，请联系我们调查并移除。",
      ],
    },
    {
      heading: "11. 跨境处理",
      paragraphs: [
        "我们的服务提供方可能在你所在国家以外的地区处理信息。在法律要求时，我们会采用合同保障措施和提供方安全条款进行跨境传输。你可以联系我们了解适用于你所在地区的保障措施。",
      ],
    },
    {
      heading: "12. 政策更新",
      paragraphs: [
        "当服务、提供方或法律要求变化时，我们可能更新本政策。我们会修改上方日期，并在法律要求时对重大变更提供额外通知。更新生效后继续使用，即表示你已阅读修订后的政策。",
      ],
    },
    {
      heading: "13. 联系方式",
      paragraphs: [
        "隐私请求或问题请发送至 privacy@ai-image-generator.app；账号或服务问题请联系 support@ai-image-generator.app。请勿在支持消息中包含密码。",
      ],
    },
  ],
};

const documents = {
  "zh-CN": { terms: termsZh, privacy: privacyZh },
  en: { terms: termsEn, privacy: privacyEn },
} as const;

export function getLegalDocument(
  locale: SupportedLocale,
  kind: "terms" | "privacy",
): LegalDocument {
  return documents[locale][kind];
}
