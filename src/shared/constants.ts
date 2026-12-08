export const APP_NAME = '需求转译台'
export const APP_SUBTITLE = '把模糊需求，变成可验收的分析'
export const APP_VERSION = '0.1.0'

/** 少于该字数直接判为信息不足，不调用模型 */
export const MIN_REQUIREMENT_LENGTH = 10

/** 示例需求，用于首次使用快速体验 */
export const SAMPLE_REQUIREMENTS: Array<{ title: string; text: string }> = [
  {
    title: '老板一句话',
    text: '用户说我们的下单太慢了，能不能优化一下，下周就要上线。'
  },
  {
    title: '运营口头需求',
    text: '给商品详情页加一个猜你喜欢的模块，要能带销量，最好能提高转化率。'
  },
  {
    title: '后台管理需求',
    text: '后台要能批量导出订单数据，财务那边每个月都要用，格式要能直接对账。'
  }
]

/** 常用约束选项，作为输入时的快捷标签 */
export const CONSTRAINT_PRESETS = ['工期紧', '预算有限', '需合规审查', '依赖第三方接口', '存量数据需迁移']

export const BIZ_DOMAINS = ['电商', '内容', '工具', '后台', '其他'] as const
export const PRODUCT_FORMS = ['App', '小程序', 'H5', 'PC', '后台系统'] as const

/** 参考文件：支持的扩展名 */
export const REFERENCE_FILE_EXTENSIONS = [
  'xlsx',
  'xls',
  'xlsm',
  'csv',
  'tsv',
  'txt',
  'md',
  'json'
] as const

/** 参考文件：最多添加数量与单文件大小上限 */
export const MAX_REFERENCE_FILES = 6
export const MAX_REFERENCE_FILE_BYTES = 10 * 1024 * 1024
