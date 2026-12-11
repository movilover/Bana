import { addDoc, collection, doc, getDocs, increment, query, serverTimestamp, updateDoc, where } from 'firebase/firestore';
import { db } from '@/src/firebase';
import { checkPairBlockedAndPrivacy } from '@/src/lib/webrtcCalling';

type Person = { uid: string; displayName: string; username: string; avatarUrl?: string };
type StoryRef = { id: string; authorName: string; authorUsername: string; caption?: string; mediaUrl?: string; mediaType?: string };

/** Puts a Story reply or reaction into the 1:1 chat with the Story's author. */
export async function sendStoryMessage(me: Person, friend: Person, story: StoryRef, text: string) {
  const privacy = await checkPairBlockedAndPrivacy(me.uid, friend.uid, 'message');
  if (privacy.status === 'blocked' || privacy.status === 'denied') throw new Error(privacy.reason || 'You cannot message this user.');
  const meta = (p: Person) => ({ displayName: p.displayName, username: p.username, avatarUrl: p.avatarUrl || '' });
  const snap = await getDocs(query(collection(db, 'conversations'), where('participantIds', 'array-contains', me.uid)));
  let convId = snap.docs.find((d) => !d.data().isGroup && d.data().participantIds?.includes(friend.uid))?.id;
  const last = { lastMessageText: text.slice(0, 100), lastMessageSenderId: me.uid, updatedAt: serverTimestamp() };
  if (!convId) {
    const request = privacy.status === 'request';
    convId = (await addDoc(collection(db, 'conversations'), {
      ...last,
      participantIds: [me.uid, friend.uid],
      participantMeta: { [me.uid]: meta(me), [friend.uid]: meta(friend) },
      isGroup: false,
      isRequest: request,
      ...(request ? { requestRecipientId: friend.uid } : {}),
      unreadCounts: { [friend.uid]: 1 },
      createdAt: serverTimestamp(),
    })).id;
  } else {
    await updateDoc(doc(db, 'conversations', convId), { ...last, [`unreadCounts.${friend.uid}`]: increment(1) }).catch(() => {});
  }
  await addDoc(collection(db, 'messages'), {
    conversationId: convId,
    senderId: me.uid,
    type: 'shared_post',
    text,
    sharedTargetId: story.id,
    sharedSnapshot: {
      targetType: 'story',
      authorName: story.authorName,
      authorUsername: story.authorUsername,
      content: (story.caption || 'Story').slice(0, 220),
      mediaUrl: story.mediaType === 'image' ? story.mediaUrl || '' : '',
    },
    readBy: [me.uid],
    isEdited: false,
    isDeleted: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}
