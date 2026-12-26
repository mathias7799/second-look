import { newOrder } from './server/order'
import { Basket } from './ui/basket'
import './styles/shop.css'

const order = newOrder('1', 'someone@example.com', [{ price: 250, count: 2 }])
export default function App() { return <main><p>{order.id} {order.email} {order.total} {order.paidAt}</p><Basket lines={[]} voucher={0} /></main> }
