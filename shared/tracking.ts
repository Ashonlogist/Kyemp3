/** Where an order is, from the supplier to the buyer. In this order. */
export const STAGES = [
  { key: 'ordered', title: 'Ordered', body: 'The supplier has the order.' },
  { key: 'shipped', title: 'Shipped', body: "It's left the supplier and is on its way to Ghana." },
  { key: 'at_port', title: 'At the port', body: "It's in Ghana and going through customs." },
  { key: 'ready', title: 'Ready for pickup', body: "It's here. Your pickup code shows up once your order is checked." },
] as const
export type Stage = typeof STAGES[number]['key']
export const stageIndex = (key: unknown) => STAGES.findIndex(s => s.key === key)
