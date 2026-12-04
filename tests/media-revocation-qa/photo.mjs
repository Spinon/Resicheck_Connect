import {createHash} from 'node:crypto';
export const photo=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAFElEQVR4nGNoIBEwjGoY1TB8NQAAJYSAEGy7FvQAAAAASUVORK5CYII=','base64');
export const hash=b=>createHash('sha256').update(b).digest('hex');
export const id=n=>'04100000-0000-4000-8000-'+String(n).padStart(12,'0');
export const [north,south,chat,otherChat,message,attachment]=[1,2,3,4,5,6].map(id);
export const email=role=>role+'@media-041.example.test';
